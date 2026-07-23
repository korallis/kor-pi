#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
if [[ -f package-lock.json ]]; then npm ci; else npm install; fi
npm test
pi install "$ROOT"
# Pi normalizes local packages relative to settings. kor-pi deliberately records an
# absolute path so global discovery is independent of any future resolution context.
SETTINGS="${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/settings.json"
node - "$ROOT" "$SETTINGS" <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const [root, settingsPath] = process.argv.slice(2);
const settings = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
settings.packages = (settings.packages ?? []).map((entry) => {
  if (typeof entry !== "string" || entry.startsWith("npm:") || entry.startsWith("git:")) return entry;
  return path.resolve(path.dirname(settingsPath), entry) === path.resolve(root) ? path.resolve(root) : entry;
});
fs.writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
NODE
echo "kor-pi installed globally from $ROOT"
echo "Restart Pi, then run /kor-doctor and /coordinate <task>."
