import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8");
const defaults = JSON.parse(await readFile(new URL("../config/defaults.json", import.meta.url), "utf8"));

test("coordinate supports plan-only and from-plan checkpoints", () => {
  assert.match(source, /--plan-only/);
  assert.match(source, /from-plan/);
  assert.match(source, /writeWorkspacePlan/);
  assert.match(source, /plan-\$\{run\.id\}\.md/);
  assert.equal(defaults.planOutputDir, ".kor");
});

test("fusion uses neutral worker brief instead of planner contract alone", () => {
  assert.match(source, /loadWorkerBrief/);
  assert.match(source, /Neutral worker contract/);
  assert.match(source, /workerBrief: true/);
});

test("kor-replay command is registered", () => {
  assert.match(source, /registerCommand\("kor-replay"/);
  assert.match(source, /buildMissionReport/);
});
