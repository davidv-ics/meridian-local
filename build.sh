#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist
name=dist/meridian-local-0.1.1-linux.run
cat >"$name" <<'HEADER'
#!/usr/bin/env bash
set -euo pipefail
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
sed '1,/^__ARCHIVE__$/d' "$0" | base64 -d | tar -xz -C "$dir"
bash "$dir/install.sh"
exit 0
__ARCHIVE__
HEADER
tar --sort=name --mtime=@0 --owner=0 --group=0 -czf - package.json package-lock.json setup.mjs server.mjs model.mjs index.html app.js style.css icon.svg manifest.webmanifest install.sh README.md | base64 >> "$name"
chmod +x "$name"
(cd dist && sha256sum meridian-local-0.1.1-linux.run >SHA256SUMS)
