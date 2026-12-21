#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
target="$HOME/.local/share/meridian"
for tool in npm node systemctl tailscale journalctl; do command -v "$tool" >/dev/null; done
node -e 'const [m,n]=process.versions.node.split(".").map(Number); if(m<24||m===24&&n<14)throw Error("Node.js 24.14+ required")'
mkdir -p "$target"
if [[ ! -f "$target/local.json" ]]; then
 test -r "${MODEL_PRESET:-$HOME/.config/llama.cpp/qwen-models.ini}" || { echo 'Set MODEL_PRESET to the llama.cpp router INI path.';exit 1; }
 systemctl --user cat "${MODEL_UNIT:-qwen27b-vulkan.service}" >/dev/null
fi
tailscale serve status --json | node -e '
const s=JSON.parse(require("fs").readFileSync(0,"utf8"))
for (const [p,v] of [[8443,9711],[10000,9714]]) {
 if(s.TCP?.[p]&&!Object.entries(s.Web||{}).some(([k,w])=>k.endsWith(":"+p)&&w.Handlers?.["/"]?.Proxy==="http://127.0.0.1:"+v))throw Error("Occupied Tailscale port "+p)
 if(Object.entries(s.AllowFunnel||{}).some(([k,b])=>b&&k.endsWith(":"+p)))throw Error("Funnel enabled")
}'
if [[ "$PWD" != "$target" ]];then cp package*.json *.mjs index.html style.css app.js icon.svg manifest.webmanifest README.md "$target/";fi
cd "$target"
npm ci --no-fund --no-audit
node setup.mjs
node server.mjs --init
systemctl --user daemon-reload
systemctl --user enable meridian.service meridian-code.service
systemctl --user restart meridian.service meridian-code.service
tailscale serve --bg --https=8443 http://127.0.0.1:9711
tailscale serve --bg --https=10000 http://127.0.0.1:9714
printf 'Workspace password is stored in %s/password.env\n' "$target"
