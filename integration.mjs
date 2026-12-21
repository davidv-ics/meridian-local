// Use a temporary router, mock system commands and isolated loopback ports.
// No systemd actions, model weights or credentials are needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import { spawn } from "node:child_process";
import http from "node:http";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createRequire } from "node:module";
import { dirname } from "node:path";

const require = createRequire(import.meta.url);
test("control API, settings, discovery, switching and rollback", async (t) => {
  const tmp = fs.mkdtempSync(os.tmpdir() + "/meridian-test-");
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const put = (k, v) => fs.writeFileSync(tmp + "/" + k, v, { mode: 0o700 });
  const get = (k) => fs.readFileSync(tmp + "/" + k, "utf8");
  const ports = [];
  for (let i = 0; i < 5; i++) {
    const s = http.createServer().listen(0, "127.0.0.1");
    await once(s, "listening");
    ports.push(s);
  }
  const numbers = ports.map((s) => s.address().port);
  const backend = ports.pop();
  let loaded = "alpha";
  backend.on("request", async (req, res) => {
    let b = "";
    for await (const x of req) b += x;
    if (req.url === "/models/load") loaded = JSON.parse(b).model;
    const data = ["alpha", "beta", "broken"].map((id) => ({
      id,
      status: {
        value:
          id !== loaded ? "unloaded" : id === "broken" ? "failed" : "loaded",
      },
    }));
    res.end(JSON.stringify(req.url.startsWith("/slots") ? [] : { data }));
  });
  t.after(() => backend.close());
  fs.mkdirSync(tmp + "/code");
  fs.mkdirSync(tmp + "/models");
  put("models/beta.gguf", "");
  put("models/broken.gguf", "");
  put("models/mmproj-x.gguf", "");
  put(
    "router.ini",
    "version = 1\n[alpha]\nmodel = /tmp/alpha.gguf\nctx-size = 16384\n",
  );
  put(
    "local.json",
    JSON.stringify({
      unit: "test.service",
      preset: tmp + "/router.ini",
      root: tmp + "/models",
      port: numbers[4],
      host: "host.test",
      login: "owner",
    }),
  );
  for (const cmd of ["systemctl", "journalctl", "tailscale"])
    put(cmd, '#!/bin/sh\necho "{}"\n');
  put(
    "model.mjs",
    fs.readFileSync(new URL("model.mjs", import.meta.url), "utf8"),
  );
  let src = fs.readFileSync(new URL("server.mjs", import.meta.url), "utf8");
  for (const [i, n] of numbers.slice(0, 4).entries())
    src = src.replaceAll(String(9711 + i), String(n));
  put("server.mjs", src);
  fs.mkdirSync(tmp + "/node_modules");
  fs.symlinkSync(
    dirname(require.resolve("http-proxy/package.json")),
    tmp + "/node_modules/http-proxy",
  );
  await Promise.all(ports.map((s) => new Promise((r) => s.close(r))));
  const child = spawn(process.execPath, [tmp + "/server.mjs"], {
    env: { ...process.env, PATH: tmp },
    stdio: "inherit",
  });
  t.after(() => child.kill());
  const send = (data, login = "owner") =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          host: "127.0.0.1",
          port: numbers[0],
          method: data ? "POST" : "GET",
          path: data ? "/command" : "/data",
          headers: {
            Host: "host.test:8443",
            "tailscale-user-login": login,
            "x-meridian": "1",
          },
        },
        async (res) => {
          let text = "";
          for await (const c of res) text += c;
          resolve({ code: res.statusCode, ...JSON.parse(text) });
        },
      );
      req.on("error", reject);
      req.end(data ? JSON.stringify(data) : null);
    });
  for (let i = 0; i < 40; i++) {
    if (await send().catch(() => false)) break;
    await delay(50);
  }
  assert.equal((await send(null, "stranger")).code, 403);
  const initial = await send();
  assert.deepEqual(initial.models.sort(), [
    "alpha",
    "beta.gguf",
    "broken.gguf",
  ]);
  assert.equal(
    (
      await send({
        action: "apply",
        enableThinking: true,
        model: "alpha",
        values: { ...initial.values, temp: "0.8" },
      })
    ).code,
    200,
  );
  assert.equal((await send()).values.temp, "0.8");
  assert.equal((await send()).thinking, true);
  assert.equal(
    (await send({ action: "switch", model: "beta.gguf" })).code,
    200,
  );
  assert.equal(JSON.parse(get("code/opencode.json")).model, "local/beta");
  assert.equal((await send()).thinking, false);
  const saved = get("router.ini");
  assert.equal(
    (await send({ action: "switch", model: "broken.gguf" })).code,
    400,
  );
  assert.equal(get("router.ini"), saved);
  assert.equal(loaded, "beta");
  assert.equal((await send({ action: "switch", model: "alpha" })).code, 200);
  assert.equal((await send()).values.temp, "0.8");
  assert.equal((await send()).thinking, true);
});
