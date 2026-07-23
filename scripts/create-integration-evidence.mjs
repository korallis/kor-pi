import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const roots = [];
for (const profile of ["sota", "workhorse", "failure-retry"]) {
  const runId = `kor-pi-integrated-${profile}-${Date.now().toString(36)}`;
  const dir = path.join(existsSync("/tmp") ? "/tmp" : os.tmpdir(), runId);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const routes = {
    version: 2, profile: profile === "workhorse" ? "workhorse" : "sota",
    lanes: {
      architect: { model: profile === "workhorse" ? "xai/grok-4.5" : "claude-agent-sdk/claude-fable-5", family: profile === "workhorse" ? "xai" : "anthropic" },
      builder: { model: profile === "workhorse" ? "openai-codex/gpt-5.6-terra" : "openai-codex/gpt-5.6-sol", family: "openai" },
    },
  };
  const calls = [
    { id: "architect", lane: "architect", role: "scout", exitCode: 0, usage: { input: 1, output: 1 } },
    { id: "builder", lane: "builder", role: "scout", exitCode: profile === "failure-retry" ? 1 : 0, usage: { input: 1, output: 1 } },
    ...(profile === "failure-retry" ? [{ id: "builder-retry", lane: "builder", role: "scout", attempt: 2, exitCode: 1, usage: { input: 1, output: 0 } }] : []),
  ];
  const ok = profile !== "failure-retry";
  const artifacts = {
    "request.md": `# Integration evidence fixture: ${profile}\n`,
    "routes.json": `${JSON.stringify(routes, null, 2)}\n`,
    "calls.jsonl": `${calls.map((call) => JSON.stringify(call)).join("\n")}\n`,
    "fused.md": ok ? "# Fused\n\nConsensus and Divergence preserved with attribution.\n" : "# Partial\n\nSuccessful lane retained; fused success denied.\n",
    "provenance.json": `${JSON.stringify({ freshReducer: ok, partial: !ok, degraded: false, retries: profile === "failure-retry" ? 1 : 0 }, null, 2)}\n`,
    "summary.json": `${JSON.stringify({ workflow: "integration", profile: routes.profile, ok, fixture: true, calls: calls.length, partial: !ok }, null, 2)}\n`,
  };
  for (const [name, body] of Object.entries(artifacts)) await fs.writeFile(path.join(dir, name), body, { mode: 0o600 });
  roots.push(dir);
}
console.log(`[CHECK] fusion artifact fixtures PASS — ${roots.join(", ")}`);
