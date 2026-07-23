#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
if ! command -v bun >/dev/null 2>&1; then
  echo "kor-pi requires Bun 1.3.14+ (https://bun.sh)" >&2
  exit 1
fi
bun -e 'const v = Bun.version.split(".").map(Number); if (v[0] < 1 || (v[0] === 1 && (v[1] < 3 || (v[1] === 3 && v[2] < 14)))) { console.error("kor-pi requires Bun 1.3.14+; found " + Bun.version); process.exit(1); }'
bun install --frozen-lockfile
bun run test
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
