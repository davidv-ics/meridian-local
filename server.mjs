import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import proxy from "http-proxy";
import { parse, update, agent, write, fields, guideMemory } from "./model.mjs";
process.chdir(import.meta.dirname);
const read = (p) => fs.readFileSync(p, "utf8"),
  cfg = JSON.parse(read("local.json"));
const base = "http://127.0.0.1:" + cfg.port,
  system = async (...args) =>
    (
      await promisify(execFile)("systemctl", ["--user", ...args], {
        timeout: 45000,
      })
    ).stdout.trim();
const request = async (url, body) => {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(3500),
    ...(body && {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  return r.json();
};
const list = () => parse(read(cfg.preset));
const preferences = fs.existsSync("preferences.json")
  ? JSON.parse(read("preferences.json"))
  : {};
const thinking = () => preferences[id]?.thinking === true;

let id = fs.existsSync("selected") ? read("selected") : list()[0].id;
if (!list().some((m) => m.id === id)) id = list()[0].id;
function sync() {
  write(
    "code/opencode.json",
    JSON.stringify(agent(list().find((m) => m.id === id)), null, 2),
  );
  write("selected", id);
}
sync();
if (process.argv.includes("--init")) process.exit();
let logs = fs.existsSync("activity.json")
    ? JSON.parse(read("activity.json"))
    : [],
  history = [],
  busy = "",
  state = {},
  last,
  offload = null,
  modelStatus = "",
  lastLoad = 0;
function log(message) {
  logs.unshift({ time: Date.now(), message });
  logs.length = Math.min(200, logs.length);
  write("activity.json", JSON.stringify(logs));
}
function counters() {
  const c = read("/proc/stat")
    .split("\n")[0]
    .split(/\s+/)
    .slice(1, 9)
    .map(Number);
  const mem = Object.fromEntries(
    [...read("/proc/meminfo").matchAll(/^(\w+):\s+(\d+)/gm)].map((x) => [
      x[1],
      +x[2] / 1048576,
    ]),
  );
  const net = [...read("/proc/net/dev").matchAll(/^\s*([^: ]+):\s*(.+)$/gm)]
    .filter(
      (x) =>
        !["lo", "tailscale0"].includes(x[1]) &&
        fs.existsSync("/sys/class/net/" + x[1] + "/device"),
    )
    .map((x) => x[2].split(/\s+/).map(Number));
  return {
    t: Date.now(),
    sum: c.reduce((a, b) => a + b),
    idle: c[3] + c[4],
    total: mem.MemTotal,
    used: mem.MemTotal - mem.MemAvailable,
    rx: net.length ? net.reduce((a, b) => a + b[0], 0) : null,
    tx: net.length ? net.reduce((a, b) => a + b[8], 0) : null,
  };
}
async function sample() {
  const a = counters(),
    dt = last ? (a.t - last.t) / 1000 : 0;
  const rate = (k) =>
    dt > 0 && a[k] != null && last[k] != null && a[k] >= last[k]
      ? (a[k] - last[k]) / dt
      : null;
  const cpu =
    dt && a.sum > last.sum
      ? Math.max(0, 100 * (1 - (a.idle - last.idle) / (a.sum - last.sum)))
      : null;
  let status = "Offline",
    slots = [],
    charged = null,
    limit = null;
  const [router, unit, code, tail] = await Promise.all([
    request(base + "/models").catch(() => null),
    system(
      "show",
      cfg.unit,
      "-p",
      "MemoryCurrent",
      "-p",
      "EffectiveMemoryMax",
      "-p",
      "InvocationID",
    ).catch(() => ""),
    request("http://127.0.0.1:9712/health").catch(() => null),
    promisify(execFile)("tailscale", ["status", "--json"], { timeout: 2200 })
      .then(({ stdout }) => JSON.parse(stdout).BackendState === "Running")
      .catch(() => false),
  ]);
  const bytes = (k) => {
    const n = Number(unit.match(new RegExp(k + "=(\\d+)"))?.[1]);
    return n < 2 ** 60 ? n / 2 ** 30 : null;
  };
  charged = bytes("MemoryCurrent");
  limit = bytes("EffectiveMemoryMax");
  if (router) {
    const m = router.data.find((x) => x.id === id);
    status = m?.status?.value || "Missing";
    if (status === "loaded") {
      slots = await request(
        base + "/slots?model=" + encodeURIComponent(id),
      ).catch(() => []);
      if (!offload && a.t - lastLoad > 5000) {
        lastLoad = a.t;
        const journal = await promisify(execFile)("journalctl", [
          "--user",
          "-u",
          cfg.unit,
          "-n",
          "1",
          "--grep",
          "offloaded [0-9]+/[0-9]+ layers to GPU",
          "_SYSTEMD_INVOCATION_ID=" + unit.match(/InvocationID=(\w+)/)?.[1],
          "-o",
          "cat",
          "--no-pager",
        ]).catch(() => ({ stdout: "" }));
        const lines = journal.stdout
          .split("load_tensors: loading model tensors")
          .at(-1);
        offload =
          [...lines.matchAll(/offloaded (\d+\/\d+) layers to GPU/g)].at(
            -1,
          )?.[1] || null;
      }
    } else offload = null;
  }
  if (state.tail !== undefined && state.tail !== tail)
    log(tail ? "Tailscale connected" : "Tailscale disconnected");
  if (state.code !== undefined && state.code !== !!code?.isOpenCodeReady)
    log(code?.isOpenCodeReady ? "Workspace ready" : "Workspace unavailable");
  if (modelStatus !== status) {
    log(id + " · " + status);
    modelStatus = status;
  }
  const working = slots.some((s) => s.is_processing);
  let phase = null;
  const active = slots.find((x) => x.is_processing);
  const decoded = active?.next_token?.[0]?.n_decoded || 0;
  const speed =
    dt &&
    decoded > 0 &&
    state.task === active.id_task &&
    decoded >= state.decoded
      ? (decoded - state.decoded) / dt
      : null;
  if (working && !decoded) {
    const { stdout } = await promisify(execFile)("journalctl", [
      "--user",
      "-u",
      cfg.unit,
      "-n",
      "60",
      "-o",
      "cat",
      "--no-pager",
    ]).catch(() => ({ stdout: "" }));
    const lines = stdout.split("new prompt,").at(-1);
    const match = [
      ...lines.matchAll(
        /prompt processing, n_tokens =\s*(\d+), progress = ([\d.]+).*? ([\d.]+) tokens per second/g,
      ),
    ].at(-1);
    if (
      match &&
      !lines.includes("prompt done") &&
      !lines.includes("prompt eval time")
    )
      phase = {
        tokens: +match[1],
        percent: Math.round(+match[2] * 100),
        speed: +match[3],
      };
  }
  if (state.working !== undefined && state.working !== working)
    log(working ? "Inference started" : "Inference ended");
  history.push({
    t: a.t,
    cpu,
    used: a.used,
    charged,
    rx: rate("rx"),
    tx: rate("tx"),
  });
  last = a;
  history = history.filter((x) => a.t - x.t < 300000);
  state = {
    decoded,
    speed,
    task: active?.id_task,
    phase,
    status,
    working,
    slots: slots.length,
    total: a.total,
    limit,
    offload,
    tail,
    code: !!code?.isOpenCodeReady,
  };
}
async function poll() {
  try {
    await sample();
  } catch (e) {
    console.error(e.message);
  }
  setTimeout(poll, 2000);
}
log("Console started");
poll();
async function load() {
  offload = null;
  lastLoad = 0;
  await request(base + "/models/load", { model: id });
  for (let i = 0; i < 90; i++) {
    await sleep(1000);
    const m = (await request(base + "/models")).data.find((x) => x.id === id);
    if (m?.status.value === "loaded") return;
    if (!m || ["failed", "unloaded"].includes(m.status.value)) break;
  }
  throw Error("Load failed");
}
function catalog() {
  if (!fs.existsSync(cfg.root)) return [];
  return fs
    .readdirSync(cfg.root, { recursive: true, withFileTypes: true })
    .filter(
      (f) =>
        f.isFile() &&
        /\.gguf$/i.test(f.name) &&
        !/^mmproj/i.test(f.name) &&
        (!/-\d+-of-\d+\.gguf$/i.test(f.name) ||
          /-0*1-of-\d+\.gguf$/i.test(f.name)) &&
        !/[\r\n]/.test(f.name),
    )
    .map((f) => path.join(f.parentPath, f.name))
    .filter((p) => !/[\r\n]/.test(p) && !list().some((m) => m.file === p));
}
async function restart() {
  await system("reset-failed", cfg.unit).catch(() => {});
  await system("restart", cfg.unit);
  for (let i = 0; i < 30; i++) {
    if (await request(base + "/models").catch(() => null)) return;
    await sleep(500);
  }
  throw Error("Router unavailable");
}
async function change({ action, model, values, enableThinking }) {
  if (action === "start") {
    await system("reset-failed", cfg.unit).catch(() => {});
    await system("start", cfg.unit);
    await sleep(1200);
    await load();
    return;
  }
  if (action === "stop") {
    await system("stop", cfg.unit);
    return;
  }
  if (!["apply", "switch"].includes(action)) throw Error("Unknown command");
  const original = read(cfg.preset),
    old = id;
  let next = original;
  if (action === "apply") {
    if (model !== id) throw Error("Refresh the page first");
    next = update(original, id, values);
  } else if (!list().some((m) => m.id === model)) {
    const file = catalog().find((p) => path.relative(cfg.root, p) === model);
    if (!file) throw Error("Model unavailable");
    model = path.basename(file, ".gguf").replace(/[^\w.-]/g, "-");
    if (!model || list().some((m) => m.id === model))
      throw Error("Duplicate profile");
    next +=
      "\n[" +
      model +
      "]\nmodel = " +
      file +
      "\nctx-size = 16384\nbatch-size = 256\nubatch-size = 64\n";
  }
  write("backup.ini", original);
  try {
    write(cfg.preset, next);
    id = model;
    await restart();
    await load();
    sync();
    await system("restart", "meridian-code");
    if (action === "apply" && typeof enableThinking === "boolean") {
      preferences[id] = { thinking: enableThinking };
      write("preferences.json", JSON.stringify(preferences));
    }
  } catch (e) {
    id = old;
    write(cfg.preset, original);
    sync();
    log("Restoring previous profile");
    await restart();
    await load();
    await system("restart", "meridian-code");
    throw Error("Change failed · previous profile restored");
  }
}
async function body(req) {
  let b = "";
  req.setEncoding("utf8");
  for await (const chunk of req) {
    b += chunk;
    if (b.length > 4000000) throw Error("Too large");
  }
  return JSON.parse(b);
}
function json(res, data, status = 200) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
function allowed(req, port) {
  const host = cfg.host + ":" + port;
  return (
    req.headers.host === host &&
    req.headers["tailscale-user-login"] === cfg.login &&
    (!req.headers.origin || req.headers.origin === "https://" + host) &&
    (!req.headers["sec-fetch-site"] ||
      (req.method === "GET" &&
        req.url === "/" &&
        req.headers["sec-fetch-mode"] === "navigate") ||
      ["none", "same-origin", "same-site"].includes(
        req.headers["sec-fetch-site"],
      ))
  );
}
const bind = (port, fn) => http.createServer(fn).listen(port, "127.0.0.1");
bind(9711, async (req, res) => {
  if (!allowed(req, 8443))
    return json(res, { error: "Use your own Tailscale account" }, 403);
  try {
    if (req.url === "/data") {
      const profiles = list(),
        m = profiles.find((x) => x.id === id);
      return json(res, {
        ...state,
        busy,
        id,
        history,
        logs,
        values: m.values,
        thinking: thinking(),
        file: path.basename(m.file),
        models: [
          ...profiles.map((x) => x.id),
          ...catalog().map((p) => path.relative(cfg.root, p)),
        ],
        fields,
      });
    }
    if (
      req.url === "/command" &&
      req.method === "POST" &&
      req.headers["x-meridian"] === "1"
    ) {
      const data = await body(req);
      if (busy) return json(res, { error: "Change in progress" }, 409);
      if (!["apply", "start", "stop", "switch"].includes(data.action))
        return json(res, {}, 400);
      busy = data.action;
      log("Requested · " + busy);
      try {
        await change(data);
        log("Completed · " + busy);
        return json(res, { ok: true });
      } catch (e) {
        log("Failed · " + busy);
        return json(res, { error: e.message.slice(0, 150) }, 400);
      } finally {
        busy = "";
      }
    }
    const asset = {
      "/": "index.html",
      "/app.js": "app.js",
      "/manifest.webmanifest": "manifest.webmanifest",
      "/icon.svg": "icon.svg",
      "/style.css": "style.css",
    }[req.url];
    if (typeof asset !== "string") return res.writeHead(404).end();
    res.writeHead(200, {
      "Content-Type":
        asset === "icon.svg"
          ? "image/svg+xml"
          : asset === "manifest.webmanifest"
            ? "application/manifest+json"
            : asset.endsWith("js")
              ? "text/javascript"
              : asset.endsWith("css")
                ? "text/css"
                : "text/html",
      "Content-Security-Policy":
        "default-src 'self'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; base-uri 'none'",
      "Cache-Control": "no-cache",
    });
    res.end(read(asset));
  } catch {
    json(res, { error: "Console unavailable" }, 500);
  }
});
const ui = proxy.createProxyServer({
  target: "http://127.0.0.1:9712",
  ws: true,
});
ui.on("error", (_, req, res) => {
  if (res.writeHead) res.writeHead(502);
  res.end();
});
bind(9714, (req, res) =>
  allowed(req, 10000) ? ui.web(req, res) : res.writeHead(403).end(),
).on("upgrade", (req, socket, head) =>
  allowed(req, 10000) ? ui.ws(req, socket, head) : socket.destroy(),
);
const llm = proxy.createProxyServer({ target: base });
llm.on("error", (_, req, res) => res.writeHead(502).end());
bind(9713, async (req, res) => {
  if (req.headers.origin || req.headers.host !== "127.0.0.1:9713")
    return res.writeHead(403).end();
  if (req.url === "/v1/models") return llm.web(req, res);
  if (req.url !== "/v1/chat/completions" || req.method !== "POST")
    return res.writeHead(404).end();
  try {
    const data = await body(req);
    if (data.model !== id || busy)
      return json(res, { error: "Select current profile" }, 409);
    const v = list().find((m) => m.id === id).values;
    for (const [k, x] of Object.entries(v))
      if (
        !["ctx-size", "n-gpu-layers", "batch-size", "ubatch-size"].includes(k)
      )
        data[k === "temp" ? "temperature" : k.replaceAll("-", "_")] = +x;
    data.chat_template_kwargs = { enable_thinking: thinking() };
    guideMemory(data);
    log("Workspace request · " + (data.tools?.length || 0) + " tools");
    const s = await fetch(base + req.url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.any([AbortSignal.timeout(600000), resSignal(res)]),
    });
    res.writeHead(s.status, {
      "Content-Type": s.headers.get("content-type") || "application/json",
    });
    for await (const chunk of s.body) res.write(chunk);
    res.end();
    log("Workspace response · HTTP " + s.status);
  } catch {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  }
});
function resSignal(res) {
  const a = new AbortController();
  res.once("close", () => a.abort());
  return a.signal;
}
