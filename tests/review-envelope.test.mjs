import assert from "node:assert/strict";
import test from "node:test";
import { buildReviewEnvelope, parseReviewContract, reviewPassed } from "../extensions/kernel/index.ts";

const pass = { verdict: "PASS", findings: [], evidence: ["bun run test: pass"], requiredFixes: [], residualRisk: "none observed" };
const blocker = {
  verdict: "FAIL",
  findings: [{ severity: "BLOCKER", summary: "writer escape", evidence: "src/x.ts:10", requiredFix: "seal path" }],
  evidence: ["seeded blocker"], requiredFixes: ["seal path"], residualRisk: "critical",
};

test("authoritative review envelope never downgrades either-lane BLOCKER", () => {
  const envelope = buildReviewEnvelope(pass, blocker);
  assert.equal(envelope.verdict, "FAIL");
  assert.equal(envelope.authoritative, true);
  assert.ok(envelope.requiredFixes.includes("seal path"));
  assert.equal(reviewPassed(envelope), false);
});

test("strict review parser rejects passing verdict with unresolved high finding", () => {
  const invalid = { ...blocker, verdict: "PASS WITH NOTES" };
  assert.throws(() => parseReviewContract(JSON.stringify(invalid)), /downgrade/);
});

test("two passing lanes aggregate to PASS WITH NOTES when either has notes", () => {
  const notes = { verdict: "PASS WITH NOTES", findings: [{ severity: "LOW", summary: "note", evidence: "README:1", requiredFix: "optional polish" }], evidence: ["read"], requiredFixes: [], residualRisk: "low" };
  assert.equal(buildReviewEnvelope(pass, notes).verdict, "PASS WITH NOTES");
});

test("passing review contracts require concrete evidence and residual-risk assessment", () => {
  const emptyEvidence = { verdict: "PASS", findings: [], evidence: [], requiredFixes: [], residualRisk: "none" };
  const emptyRisk = { verdict: "PASS", findings: [], evidence: ["checked"], requiredFixes: [], residualRisk: "" };
  assert.throws(() => parseReviewContract(JSON.stringify(emptyEvidence)), /cannot pass without evidence/);
  assert.throws(() => parseReviewContract(JSON.stringify(emptyRisk)), /cannot pass without evidence/);
});

test("review contracts reject coerced values, empty finding evidence, and unknown finding fields", () => {
  const base = { verdict: "PASS WITH NOTES", findings: [], evidence: ["checked"], requiredFixes: [], residualRisk: "low" };
  assert.throws(() => parseReviewContract(JSON.stringify({ ...base, evidence: [{ command: "bun run test" }] })), /non-empty strings/);
  assert.throws(() => parseReviewContract(JSON.stringify({ ...base, findings: [{ severity: "LOW", summary: "note", evidence: "", requiredFix: "inspect", extra: true }] })), /unknown review finding field/);
});
