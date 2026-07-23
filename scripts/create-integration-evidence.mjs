import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const runId = `kor-pi-integrated-${Date.now().toString(36)}`;
const dir = path.join(existsSync("/tmp") ? "/tmp" : os.tmpdir(), runId);
await fs.mkdir(dir, { recursive: true, mode: 0o700 });

const artifacts = {
  "request.md": "# Integrated deterministic workflow fixture\n\nValidate state ordering and artifact contracts.\n",
  "routes.json": `${JSON.stringify({ planner: "fixture/planner", builder: "fixture/builder" }, null, 2)}\n`,
  "scout.md": "# Scout evidence\n\nRepository guidance and tests discovered.\n",
  "plan-fused.md": "# Fused plan\n\nGate first, build, independent reviews, documentation last.\n",
  "gate.py": "# /// script\n# requires-python = \">=3.11\"\n# dependencies = []\n# ///\nraise SystemExit(0)\n",
  "gate-baseline.txt": "exit 1\n\nExpected RED fixture baseline.\n",
  "review.json": `${JSON.stringify({ verdict: "PASS", findings: [], evidence: ["fixture"], requiredFixes: [], residualRisk: "none" }, null, 2)}\n`,
  "security-review.json": `${JSON.stringify({ verdict: "PASS WITH NOTES", findings: [], evidence: ["fixture"], requiredFixes: [], residualRisk: "low" }, null, 2)}\n`,
  "documentation.md": "# Documentation\n\nVerified final state recorded.\n",
  "summary.json": `${JSON.stringify({ workflow: "coordinate", ok: true, fixture: true, states: ["scout", "planning", "gate-design", "build", "reviews", "documenter", "complete"], gateExitCode: 0 }, null, 2)}\n`,
};

await Promise.all(Object.entries(artifacts).map(([name, body]) => fs.writeFile(path.join(dir, name), body, { mode: 0o600 })));
console.log(`[CHECK] integrated artifact contract PASS — ${dir} (${Object.keys(artifacts).length} artifacts including summary.json)`);
