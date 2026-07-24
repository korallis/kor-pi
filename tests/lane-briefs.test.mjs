import assert from "node:assert/strict";
import test from "node:test";
import { discoverAgents, loadWorkerBrief } from "../extensions/config.ts";

test("package agents expose complementary per-lane briefs", () => {
  const { agents } = discoverAgents(process.cwd(), "user");
  const byName = Object.fromEntries(agents.map((agent) => [agent.name, agent]));
  assert.match(byName.scout.briefs.architect, /Breadth|breadth|architecture/i);
  assert.match(byName.scout.briefs.builder, /Depth|depth|touch points/i);
  assert.match(byName.planner.briefs.builder, /Red-team|red-team|Attack/i);
  assert.match(byName.reviewer.briefs.architect, /Adversarial|adversarial|cross-family/i);
  assert.match(byName.reviewer.briefs.builder, /fidelity/i);
  assert.ok(!byName.scout.systemPrompt.includes("## Lane brief"));
});

test("worker brief is neutral and not a seventh ROLE_NAMES entry", async () => {
  const brief = loadWorkerBrief();
  assert.match(brief, /neutral/i);
  assert.doesNotMatch(brief, /implementation-ready plan must/i);
  const { ROLE_NAMES } = await import("../extensions/config.ts");
  assert.equal(ROLE_NAMES.length, 6);
  assert.ok(!ROLE_NAMES.includes("worker"));
});

test("kernel composes lane briefs and planner generator-critic", async () => {
  const source = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../extensions/kernel/index.ts", import.meta.url), "utf8"));
  assert.match(source, /Lane brief:/);
  assert.match(source, /runPlannerGeneratorCritic/);
  assert.match(source, /usesPlannerGeneratorCritic/);
  assert.match(source, /stage === "planner" \|\| stage\.startsWith\("planner\/"\)/);
  assert.match(source, /red-team/);
  assert.match(source, /breadth map/);
  assert.match(source, /depth trace/);
});
