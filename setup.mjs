import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { execFileSync as run } from "node:child_process";
import { homedir } from "node:os";
const dir = process.cwd(),
  home = homedir();
const cfg = home + "/.config/systemd/user";
const json = (name, obj) =>
  fs.writeFileSync(name, JSON.stringify(obj, null, 2) + "\n", { mode: 0o600 });
const { Self, User } = JSON.parse(run("tailscale", ["status", "--json"]));
const login = User[Self.UserID]?.LoginName,
  host = Self.DNSName.replace(/\.$/, "");
if (!login || !host || Self.Tags?.length)
  throw Error("Use an untagged personal Tailscale node");
if (!fs.existsSync("local.json"))
  json("local.json", {
    host,
    login,
    unit: process.env.MODEL_UNIT || "qwen27b-vulkan.service",
    preset:
      process.env.MODEL_PRESET || home + "/.config/llama.cpp/qwen-models.ini",
    port: Number(process.env.MODEL_PORT || 9931),
    root:
      process.env.MODEL_ROOT ||
      home + "/.var/app/ai.lmstudio.lm-studio/.lmstudio/models",
  });
for (const d of [cfg, "workspace", "chamber", "code"])
  fs.mkdirSync(d, { recursive: true });
if (!fs.existsSync("chamber/settings.json"))
  json("chamber/settings.json", {
    agentMemoryToolEnabled: true,
    agentMemoryDreamingEnabled: false,
  });
if (!fs.existsSync("password.env"))
  fs.writeFileSync(
    "password.env",
    "OPENCHAMBER_UI_PASSWORD=" + randomBytes(18).toString("base64url") + "\n",
    { mode: 0o600 },
  );
for (const [name, cmd] of [
  ["meridian", "server.mjs"],
  [
    "meridian-code",
    "node_modules/@openchamber/web/bin/cli.js serve --foreground --host 127.0.0.1 --port 9712",
  ],
]) {
  fs.writeFileSync(
    cfg + "/" + name + ".service",
    `[Unit]
Description=Meridian ${name === "meridian" ? "console" : "coding workspace"}
[Service]
WorkingDirectory=${dir}/workspace
${name === "meridian-code" ? "EnvironmentFile=" + dir + "/password.env" : ""}
Environment="PATH=${process.env.PATH}"
Environment=OPENCHAMBER_DATA_DIR=${dir}/chamber
Environment=OPENCODE_CONFIG_DIR=${dir}/code
Environment=OPENCODE_DISABLE_MODELS_FETCH=true
Environment=OPENCODE_DISABLE_AUTOUPDATE=true
ExecStart="${process.execPath}" ${dir}/${cmd}
Restart=on-failure
RestartSec=5
UMask=0077
[Install]
WantedBy=default.target
`,
  );
}
console.log("https://" + host + ":8443");
