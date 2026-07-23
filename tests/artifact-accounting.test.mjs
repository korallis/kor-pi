import assert from "node:assert/strict";
import { readFile, rm, stat } from "node:fs/promises";
import test from "node:test";
import { FusionKernel, writeArtifact } from "../extensions/kernel/index.ts";

test("run freezes profile routes, private modes, calls ledger, and provenance-ready manifest", async () => {
  const kernel = new FusionKernel({ startupProfile: "workhorse" });
  const run = await kernel.createRun(process.cwd(), "test", "artifact accounting");
  try {
    assert.equal((await stat(run.dir)).mode & 0o777, 0o700);
    const routes = JSON.parse(await readFile(`${run.dir}/routes.json`, "utf8"));
    assert.equal(routes.profile, "workhorse");
    assert.deepEqual(Object.keys(routes.lanes), ["architect", "builder"]);
    assert.equal(routes.lanes.architect.model, "claude-bridge/claude-sonnet-5");
    assert.equal((await stat(`${run.dir}/routes.json`)).mode & 0o777, 0o600);
    assert.equal(await readFile(`${run.dir}/calls.jsonl`, "utf8"), "");
    await writeArtifact(run, "scout/fused.md", "complete private output");
    assert.equal((await stat(`${run.dir}/scout/fused.md`)).mode & 0o777, 0o600);
  } finally { await rm(run.dir, { recursive: true, force: true }); }
});

test("summary accounting equals calls ledger totals", async () => {
  const kernel = new FusionKernel(); const run = await kernel.createRun(process.cwd(), "accounting", "totals");
  try {
    run.calls.push({ id: "mock", timestamp: new Date().toISOString(), role: "scout", lane: "architect", stage: "mock", model: "a/b", thinking: "high", tools: ["read"], attempt: 1, exitCode: 0, durationMs: 1, usage: { input: 2, output: 3, cacheRead: 4, cacheWrite: 5, cost: 0.1, turns: 1 }, retry: false });
    const summary = await kernel.finalize(run, true);
    assert.equal(summary.calls, 1); assert.equal(summary.usage.input, 2); assert.equal(summary.usage.output, 3);
  } finally { await rm(run.dir, { recursive: true, force: true }); }
});
