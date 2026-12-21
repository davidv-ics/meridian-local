import { test } from "node:test";
import assert from "node:assert/strict";
import { agent, parse, update } from "./model.mjs";
const ini =
  "version = 1\n[*]\nn-gpu-layers = all\n\n[one]\nmodel = /opt/one.gguf\nctx-size = 16384\n\n[two]\nmodel = /opt/two.gguf\ntemp = 1\n";
const [one, two] = parse(ini);
test("keeps the other profile, model paths and global options", () => {
  const next = update(ini, "one", {
    ...one.values,
    temp: "0.75",
    "ctx-size": "8192",
  });
  const [a, b] = parse(next);
  assert.equal(a.values.temp, "0.75");
  assert.equal(a.file, one.file);
  assert.equal(a.values["n-gpu-layers"], "all");
  assert.deepEqual(b, two);
  assert.equal(agent(a).providers.local.models.one.limit.context, 8192);
  assert.equal(update(next, "one", a.values), next);
});
test("reject malformed and injected settings", () => {
  for (const patch of [
    { temp: "1\n[x]" },
    { "top-k": "-1" },
    { "batch-size": "40" },
    { "n-gpu-layers": "NaN" },
    { "ctx-size": "9999999" },
    { model: "fake" },
  ])
    assert.throws(() => update(ini, "one", { ...one.values, ...patch }));
});
test("routes only the chosen profile through loopback", () => {
  const config = agent(two);
  assert.equal(config.model, "local/two");
  assert.deepEqual(Object.keys(config.providers.local.models), ["two"]);
  assert.deepEqual(config.enabled_providers, ["local"]);
  assert.equal(config.permission.bash, "ask");
  assert.match(
    config.providers.local.settings.baseURL,
    /^http:\/\/127\.0\.0\.1:/,
  );
});
import { guideMemory } from "./model.mjs";
test("only add memory syntax to agent requests and preserve user text", () => {
  const d = {
    messages: [
      { role: "system", content: "Project rules" },
      { role: "user", content: "Hello" },
    ],
  };
  guideMemory(d);
  assert.equal(d.messages[0].content, "Project rules");
  d.tools = [{ function: { name: "execute" } }];
  guideMemory(d);
  assert.match(d.messages[0].content, /^Project rules\n.*memory.read/);
  assert.equal(d.messages[1].content, "Hello");
});
