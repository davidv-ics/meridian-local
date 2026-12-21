const $ = (id) => document.getElementById(id),
  el = (tag, text, cls) => {
    const e = document.createElement(tag);
    e.textContent = text || "";
    if (cls) e.className = cls;
    return e;
  };
const clock = (t) => new Date(t).toLocaleTimeString([], { hour12: false }),
  fmt = (n) => (n == null ? "—" : n.toFixed(1));
let state,
  period = 60,
  all = false,
  action,
  sending = false,
  online = false;
const target = new URL(location.href);
target.port = "10000";
$("open").href = target.href;
for (let j = 0; j < 40; j++) {
  let d = "";
  for (let i = 0; i <= 800; i += 4) {
    const x = i + j * 3,
      y =
        120 +
        j * 2.3 +
        Math.sin(x / 72) * 25 -
        83 * Math.exp(-(((x - 545) / 97) ** 2)) +
        Math.sin(x / 38 + j / 10) * 12;
    d += (i ? "L" : "M") + i + " " + y.toFixed(2);
  }
  $("art").insertAdjacentHTML(
    "beforeend",
    '<path d="' +
      d +
      '" fill="none" stroke="#76f5ce" opacity="' +
      (0.66 - j * 0.014) +
      '"/>',
  );
}
const series = [
  ["cpu", "Processor", "#78edc5"],
  ["used", "Unified memory", "#bba1ff"],
  ["network", "Network I/O", "#79bcff"],
];
for (const [id, title, c] of series) {
  const panel = el("section");
  panel.id = id;
  panel.style.setProperty("--color", c);
  panel.innerHTML =
    '<div class="metric">' +
    title +
    '</div><div class="num"></div><div class="desc"></div><div class="plot"><svg aria-hidden="true"></svg><div class="tip" hidden></div></div><div class="axis"></div>';
  $("charts").append(panel);
}
function draw(id, c, rows, max, unit, desc) {
  const box = $(id),
    plot = box.querySelector(".plot"),
    svg = plot.firstChild,
    tip = plot.lastChild,
    w = plot.clientWidth,
    h = svg.clientHeight,
    end = rows.at(-1).t,
    ms = period * 1000;
  const x = (r) => (1 - (end - r.t) / ms) * w,
    y = (r) => h - (r[id] * h) / max;
  const val = (r) => fmt(r[id]) + " " + unit;
  box
    .querySelector(".num")
    .replaceChildren(fmt(rows.at(-1)[id]), el("span", " " + unit));
  box.querySelector(".desc").textContent = desc;
  box
    .querySelector(".axis")
    .replaceChildren(
      el("span", "−" + period / 60 + " min"),
      el("span", "0 – " + Number(max.toFixed(1)) + " " + unit),
      el("span", "Now"),
    );
  let html =
    '<defs><linearGradient id="g' +
    id +
    '" x2="0" y2="1"><stop stop-color="' +
    c +
    '" stop-opacity=".35"/><stop offset="1" stop-color="' +
    c +
    '" stop-opacity=".02"/></linearGradient></defs>';
  for (let i = 0; i <= 4; i++)
    html +=
      '<path d="M0 ' +
      (h * i) / 4 +
      "H" +
      w +
      '" stroke="#ffffff17" stroke-dasharray="3 4"/>';
  let group = [];
  function line() {
    if (!group.length) return;
    const a = group[0],
      b = group.at(-1),
      d = "M" + group.map((r) => x(r) + "," + y(r)).join(" L");
    html +=
      '<path d="' +
      d +
      " V" +
      h +
      " H" +
      x(a) +
      ' Z" fill="url(#g' +
      id +
      ')"/><path d="' +
      d +
      '" fill="none" stroke="' +
      c +
      '" stroke-linejoin="round" stroke-width="2"/>';
    if (b === rows.at(-1) || group.length === 1)
      html +=
        '<circle cx="' +
        x(b) +
        '" cy="' +
        y(b) +
        '" r="3.2" fill="' +
        c +
        '"/>';
    group = [];
  }
  for (const r of rows) {
    if (r[id] == null || (group.length && r.t - group.at(-1).t > 6000)) line();
    if (r[id] != null) group.push(r);
  }
  line();
  svg.innerHTML = html;
  plot.onpointermove = (e) => {
    const px = e.clientX - plot.getBoundingClientRect().left;
    const r = rows.reduce((a, b) =>
      Math.abs(x(a) - px) < Math.abs(x(b) - px) ? a : b,
    );
    tip.hidden = Math.abs(x(r) - px) > (w * 3500) / ms;
    tip.textContent = clock(r.t) + " · " + val(r);
    tip.style.left =
      Math.max(0, Math.min(w - tip.offsetWidth, x(r) - 55)) + "px";
  };
  plot.onpointerleave = () => (tip.hidden = true);
}
function render() {
  const s = state,
    r = s.history.at(-1),
    rows = s.history.filter((z) => r.t - z.t <= period * 1000);
  const peak = Math.max(...rows.map((z) => z.rx + z.tx)),
    scale = peak >= 1048576 ? 1048576 : 1024,
    unit = scale === 1024 ? "KiB/s" : "MiB/s";
  for (const z of rows)
    z.network = z.rx == null || z.tx == null ? null : (z.rx + z.tx) / scale;
  draw("cpu", series[0][2], rows, 100, "%", "Host average · all logical cores");
  draw(
    "used",
    series[1][2],
    rows,
    s.total,
    "GiB",
    fmt(s.total - r.used) + " GiB available of " + fmt(s.total) + " GiB",
  );
  draw(
    "network",
    series[2][2],
    rows,
    Math.max(1, Math.ceil(peak / scale)),
    unit,
    r.network == null
      ? "No physical counter"
      : "↓ " +
          fmt(r.rx / scale) +
          "   ↑ " +
          fmt(r.tx / scale) +
          " " +
          unit +
          " · physical links",
  );
  $("stamp").textContent = "Updated " + clock(r.t);
  $("status").textContent = !online
    ? "Stale"
    : s.busy ||
      (s.working
        ? s.decoded
          ? "Generating"
          : s.phase
            ? "Preparing " + s.phase.percent + "%"
            : "Processing"
        : s.status === "loaded"
          ? "Ready"
          : s.status);
  $("status").className = online && s.status === "loaded" ? "" : "bad";
  $("model").textContent = s.id;
  $("file").textContent = s.file;
  $("facts").replaceChildren(
    ...Object.entries({
      Context: Number(s.values["ctx-size"]).toLocaleString(),
      "GPU layers": s.offload || "—",
      "Service RAM": fmt(r.charged) + " / " + fmt(s.limit) + " GiB",
      Temperature: s.values.temp,
      Thinking: s.thinking ? "On" : "Off",
    }).map(([k, v]) => {
      const d = el("div");
      d.append(el("span", k), v);
      return d;
    }),
  );
  $("phase").hidden = (!s.phase && !s.decoded) || !online;
  $("progress").hidden = !s.phase;
  if (s.decoded)
    $("speed").textContent =
      s.decoded + " output tokens · " + fmt(s.speed) + " tokens/s";
  if (s.phase) {
    $("progress").value = s.phase.percent;
    $("speed").textContent =
      s.phase.tokens.toLocaleString() +
      " prompt tokens · " +
      s.phase.speed.toFixed(1) +
      " tokens/s";
  }
  $("connections").replaceChildren(
    ...[
      ["Browser", online, online ? "Connected" : "Disconnected"],
      ["Tailscale", s.tail, s.tail ? "Running" : "Offline"],
      ["llama.cpp", s.status === "loaded", s.status],
      ["OpenChamber", s.code, s.code ? "Available" : "Unavailable"],
    ].map(([label, up, value]) => {
      const d = el("div", "", "row");
      d.append(
        label,
        el("span", online ? value : "Unknown", online && up ? "ok" : "bad"),
      );
      return d;
    }),
  );
  $("log").replaceChildren(
    ...s.logs.slice(0, all ? 200 : 4).map((l) => {
      const d = el("div", "", "row");
      const t = el("time", clock(l.time));
      t.title = new Date(l.time).toLocaleString();
      d.append(t, l.message);
      return d;
    }),
  );
  $("power").textContent = s.status === "loaded" ? "Stop" : "Start";
  for (const e of document.querySelectorAll(".actions button"))
    e.disabled = !online || sending || !!s.busy;
}
async function tick() {
  try {
    const resp = await fetch("/data", { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) throw Error();
    const s = await resp.json();
    if (
      !s.history.length ||
      (state?.history.at(-1).t === s.history.at(-1).t &&
        performance.now() - lastChange > 10000)
    )
      throw Error();
    if (state?.history.at(-1).t !== s.history.at(-1).t)
      lastChange = performance.now();
    state = s;
    online = true;
  } catch {
    online = false;
  }
  $("live").textContent = online ? "Live" : "Offline";
  $("live").className = online ? "" : "bad";
  if (state) render();
  setTimeout(tick, 2000);
}
let lastChange = 0;
tick();
window.onresize = () => state && render();
document.querySelectorAll("[data-sec]").forEach(
  (b) =>
    (b.onclick = () => {
      document.querySelector(".on").classList.remove("on");
      b.classList.add("on");
      period = +b.dataset.sec;
      if (state) render();
    }),
);
$("expand").onclick = () => {
  all = !all;
  $("expand").textContent = all ? "Show less" : "View all";
  render();
};
const modal = document.querySelector("dialog"),
  form = document.querySelector("form");
$("close").onclick = () => modal.close();
const names = [
  "Context tokens",
  "GPU layers (all or count)",
  "Batch size",
  "Microbatch",
  "Temperature",
  "Top P",
  "Top K",
  "Min P",
  "Repeat penalty",
  "Presence penalty",
];
function show(cmd) {
  if (!online || !state) return;
  action = cmd;
  $("content").replaceChildren();
  $("title").textContent = {
    apply: "Runtime settings",
    switch: "Switch model",
    start: "Start model",
    stop: "Stop server",
  }[cmd];
  $("submit").disabled = false;
  $("submit").textContent = {
    apply: "Apply & reload",
    switch: "Load model",
    start: "Start",
    stop: "Stop",
  }[cmd];
  $("warning").textContent =
    cmd === "start"
      ? "Load the selected profile."
      : cmd === "stop"
        ? "This ends any active response. The console stays online."
        : "Reloading interrupts active work and reconnects the workspace. Higher context or GPU settings can exhaust memory.";
  if (cmd === "apply")
    Object.entries(state.fields).forEach(([key, [min, max, step]], i) => {
      const label = el("label", names[i]),
        input = el("input");
      input.name = key;
      input.value = state.values[key];
      if (key !== "n-gpu-layers")
        Object.assign(input, { type: "number", min, max, step });
      input.required = true;
      label.append(input);
      $("content").append(label);
    });
  if (cmd === "apply") {
    const label = el("label", "Workspace thinking");
    const select = el("select");
    select.name = "thinking";
    select.add(new Option("Off", "off", false, !state.thinking));
    select.add(new Option("On", "on", false, state.thinking));
    label.append(select);
    $("content").append(label);
  }
  if (cmd === "switch") {
    const sel = el("select");
    sel.name = "model";
    for (const name of state.models)
      sel.add(new Option(name, name, false, name === state.id));
    $("content").append(sel);
    if (state.models.length === 1) {
      $("warning").textContent =
        "One model installed. Add another GGUF to the monitored model folder on the host to switch.";
      $("submit").disabled = true;
    }
  }
  form.dataset.profile = state.id;
  modal.showModal();
}
$("edit").onclick = () => show("apply");
$("switch").onclick = () => show("switch");
$("power").onclick = () => show(state.status === "loaded" ? "stop" : "start");
form.onsubmit = async (e) => {
  e.preventDefault();
  const values = Object.fromEntries(new FormData(form));
  const enableThinking = values.thinking === "on";
  delete values.thinking;
  modal.close();
  sending = true;
  render();
  $("notice").textContent = "Working…";
  try {
    const resp = await fetch("/command", {
      method: "POST",
      headers: { "x-meridian": "1", "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        model: values.model || form.dataset.profile,
        values,
        enableThinking,
      }),
    });
    const data = await resp.json();
    $("notice").textContent = data.error || "";
  } catch {
    $("notice").textContent =
      "Connection lost. Check the activity log before retrying.";
  } finally {
    sending = false;
  }
};
