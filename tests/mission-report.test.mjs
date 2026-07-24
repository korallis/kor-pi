import assert from "node:assert/strict";
import test from "node:test";
import { buildMissionReport } from "../extensions/kernel/report.ts";
import { collapseToolEvents, formatFusionReceipt } from "../extensions/kernel/intelligence.ts";

test("mission report totals stages and per-model split", () => {
  const report = buildMissionReport({
    workflow: "coordinate",
    profile: "sota",
    ok: true,
    startedAt: "2026-07-24T00:00:00.000Z",
    finishedAt: "2026-07-24T00:01:00.000Z",
    calls: [
      { id: "1", role: "scout", lane: "architect", stage: "scout-architect", model: "a/fable", durationMs: 1000, usage: { input: 10, output: 5, cost: 0.2, turns: 1 }, exitCode: 0 },
      { id: "2", role: "scout", lane: "builder", stage: "scout-builder", model: "b/sol", durationMs: 2000, usage: { input: 20, output: 5, cost: 0.3, turns: 1 }, exitCode: 0 },
    ],
    fusionReceipts: [{ stage: "scout", summary: { consensus: 9, conflicts: [], aOnly: 1, bOnly: 2, discarded: [] } }],
    gate: { digest: "abcdef", baseline: "RED", final: "GREEN", corrections: 0 },
    envelopes: [{ stage: "reviewer", verdict: "PASS", laneVerdicts: { architect: "PASS", builder: "PASS WITH NOTES" }, blocker: 0, high: 0, requiredFixes: 0 }],
    changesetStat: " extensions/kernel/index.ts | 10 ++++++",
    artifactNames: ["summary.json", "report.md"],
    fusedMarkdown: "done",
  });
  assert.match(report, /Mission report/);
  assert.match(report, /Per-model usage/);
  assert.match(report, /a\/fable/);
  assert.match(report, /Fusion receipts/);
  assert.match(report, /Diffstat/);
  assert.match(report, /report\.md/);
});

test("tool collapse merges consecutive reads", () => {
  const trail = collapseToolEvents([
    "read src/a.ts",
    "read src/b.ts",
    "read src/c.ts",
    "grep token",
    "read src/d.ts",
  ]);
  assert.equal(trail[0].verb, "read");
  assert.ok(trail[0].count >= 3);
  assert.equal(trail[1].verb, "grep");
  assert.match(formatFusionReceipt("scout", { consensus: 1, conflicts: [], aOnly: 0, bOnly: 0, discarded: [] }), /scout fused/);
});
