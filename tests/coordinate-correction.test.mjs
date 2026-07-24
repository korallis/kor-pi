import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { coordinateCompletionSatisfied } from "../extensions/commands.ts";

const source = await readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8");

test("coordinate uses one shared correction cap for gate and review failures", () => {
  assert.match(source, /const cap = positive/);
  assert.match(source, /corrections >= cap/);
  assert.match(source, /gate-review-correction/);
});

test("coordinate review corrections are seeded with request, plan, and learnings", async () => {
  assert.match(source, /buildReviewCorrectionPrompt/);
  assert.match(source, /persistWriterSession: true/);
  assert.match(source, /STATUS:\\n\$\{changeset\.status/);
  assert.match(source, /changeset = await fusion\.collectChangeSet\(run\)/);
  assert.match(source, /Post-correction changeset/);
  const kernel = await readFile(new URL("../extensions/kernel/index.ts", import.meta.url), "utf8");
  assert.match(kernel, /buildCorrectionPrompt/);
  assert.match(kernel, /ORIGINAL REQUEST/);
  assert.match(kernel, /LEARNINGS FROM PRIOR ROUNDS|LEARNINGS:/);
  assert.match(kernel, /builder\/learnings\.md/);
  assert.match(kernel, /ls-files.*--others|--others.*--exclude-standard/);
  assert.match(kernel, /changeset-status\.txt/);
  assert.match(kernel, /if \(options\.persistWriterSession\)/);
  assert.doesNotMatch(kernel, /persistWriterSession && run\.writerSessionId\) args\.push\("--session"/);
});

test("coordinate completion executes a fail-closed gate, review, evidence, and documentation matrix", () => {
  const envelope = (overrides = {}) => ({
    verdict: "PASS WITH NOTES", findings: [], evidence: ["bun run test passed"], requiredFixes: [], residualRisk: "low", laneVerdicts: { architect: "PASS", builder: "PASS WITH NOTES" }, authoritative: true, ...overrides,
  });
  assert.equal(coordinateCompletionSatisfied(true, envelope(), envelope(), true), true);
  assert.equal(coordinateCompletionSatisfied(false, envelope(), envelope(), true), false);
  assert.equal(coordinateCompletionSatisfied(true, envelope({ verdict: "FAIL" }), envelope(), true), false);
  assert.equal(coordinateCompletionSatisfied(true, envelope({ requiredFixes: ["fix auth"] }), envelope(), true), false);
  assert.equal(coordinateCompletionSatisfied(true, envelope({ evidence: [] }), envelope(), true), false);
  assert.equal(coordinateCompletionSatisfied(true, envelope(), envelope(), false), false);
  assert.match(source, /immutable gate failed; reviews and documentation skipped/);
  assert.match(source, /documentation: "skipped unless prior stages passed"/);
});
