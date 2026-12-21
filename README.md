# Meridian Local

A phone and desktop console for a personal Linux llama.cpp router. The coding workspace uses the bundled OpenCode runtime in [OpenChamber Web](https://docs.openchamber.dev/). Both browsers use the same host, files, history and project memory.

## Install

This is an integration package for an existing Linux inference host. It needs Node.js 24.14+, npm, systemd user services, Bash, tar, a personal untagged Tailscale node with HTTPS Serve access and a working llama.cpp router. Internet access is needed to install pinned npm dependencies. It does not include weights, GPU drivers or llama.cpp.

Download the .run file and SHA256SUMS from Releases. Run both commands in the download folder.

```sh
sha256sum -c SHA256SUMS
bash meridian-local-0.1.1-linux.run
```

For another host, export these variables before first install. MODEL_UNIT defaults to qwen27b-vulkan.service, MODEL_PORT to 9931, MODEL_PRESET to ~/.config/llama.cpp/qwen-models.ini and MODEL_ROOT to the LM Studio Flatpak model tree. The unit must read the writable preset via --models-preset, use --models-max 1, listen on loopback and expose /models, /models/load and /slots without an API key. Use a simple version 1 INI with an absolute model path in each named section. Use model IDs containing letters, digits, periods, underscores and dashes. Keep a backup. The first section is selected on first install.

The installer creates meridian and meridian-code user units, enables them at login and sets up private HTTPS Serve on ports 8443 and 10000. It leaves other Serve routes alone. It prints the console address. Start the router from the console if stopped. Use Open workspace and enter the generated password from ~/.local/share/meridian/password.env on the host. Use the part after the equals sign. Keep that file private.

## Operation

Choose a trusted project directory on the host. Shell and edit actions request approval by default. Review project instructions and permissions before granting access. The workspace runs as the installing Linux user with real file and shell access. It is not a sandbox. Only operate on a trusted single-user host. Local processes are trusted. The two remote routes require Tailscale Serve identity headers matching the node owner. Do not expose the loopback listeners through other proxies or enable Funnel.

[Project memory](https://docs.openchamber.dev/notes-todos-plans/#memory) is enabled for new installs. Ask the agent to remember specific decisions. Check saved entries in OpenChamber. The adapter supplies a compact memory command example to requests with the execute tool. Recall depends on model tool use. Keep essential instructions in a short AGENTS.md. Files, credentials and memory stay outside the source tree. Avoid storing secrets in prompts and project memory.

Add trusted GGUF files to MODEL_ROOT to populate Switch model. Choose a text model that supports tool calls. New profiles initially use 16K context and inherit global router settings. Editing or switching restarts the router and workspace and interrupts active work. A failed load attempts to restore the prior INI. The last copy is backup.ini in the installation directory. The workspace adapter applies sampling overrides and defaults to thinking off. Runtime settings can enable thinking per model when supported by its chat template. Sampling may be overridden by other clients connecting directly to the router.

## Measurements

The dashboard samples about every two seconds and retains five minutes in memory. CPU is non-idle time across all cores, excluding I/O wait. Memory is MemTotal minus MemAvailable. Service RAM is the systemd cgroup charge, including cache, against its effective limit. These are overlapping measures. Network shows combined receive and transmit bytes per second on physical interfaces, excluding loopback and Tailscale to avoid double counting. Gaps mark missing samples. Offload counts and prompt progress come from llama.cpp journal messages when available. Offload is not GPU busy time. Connections show host-side probes and browser reachability. The activity log keeps 200 events locally without prompt bodies.

## Build and remove

Run `npm ci`, `node --test test.mjs integration.mjs` and `bash build.sh`. Release files appear in dist/. The installer is a user-space Bash archive. Dependencies are resolved by npm ci from the lockfile. To disable access and stop the console, first confirm the routes still point to Meridian.

```sh
tailscale serve --https=8443 off
tailscale serve --https=10000 off
systemctl --user disable --now meridian meridian-code
```

Keep the data directory and any projects until backed up. The inference service and its own routes remain independent.
