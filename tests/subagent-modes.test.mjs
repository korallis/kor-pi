import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import registerTeam from "../extensions/team/index.ts";

function harness() {
  let tool;
  const commands = new Map();
  const pi = {
    registerTool(definition) { tool = definition; },
    registerCommand(name, definition) { commands.set(name, definition); },
    on() {},
    sendMessage() {},
  };
  registerTeam(pi);
  return { tool, commands };
}

function context(cwd, overrides = {}) {
  return {
    cwd,
    hasUI: false,
    isProjectTrusted: () => true,
    ui: { confirm: async () => false, setStatus() {}, notify() {}, onTerminalInput() { return () => {}; } },
    ...overrides,
  };
}

test("single and chain modes fail closed for unknown agents without spawning", async () => {
  const { tool } = harness();
  const single = await tool.execute("single", { agent: "unknown", task: "x" }, undefined, undefined, context(process.cwd()));
  assert.match(single.content[0].text, /Unknown agent/i);
  const chain = await tool.execute("chain", { chain: [{ agent: "unknown", task: "first" }, { agent: "builder", task: "{previous}" }] }, undefined, undefined, context(process.cwd()));
  assert.match(chain.content[0].text, /Chain stopped at step 1/i);
  assert.equal(chain.details.results.length, 1);
});

test("parallel mode enforces the task-count bound before child execution", async () => {
  const { tool } = harness();
  const tasks = Array.from({ length: 9 }, (_, index) => ({ agent: "scout", task: `task ${index}` }));
  const result = await tool.execute("parallel", { tasks }, undefined, undefined, context(process.cwd()));
  assert.match(result.content[0].text, /Too many parallel tasks/i);
  assert.equal(result.details.results.length, 0);
});

test("project config confirmation cannot be bypassed by a tool argument", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kor-pi-project-confirm-"));
  const previous = process.env.KOR_PI_APPROVE_PROJECT_RESOURCES;
  delete process.env.KOR_PI_APPROVE_PROJECT_RESOURCES;
  try {
    await mkdir(path.join(root, ".pi"));
    await writeFile(path.join(root, ".pi", "kor-pi.json"), JSON.stringify({ version: 1, roles: { planner: { thinking: "low" } } }));
    const { tool } = harness();
    const headless = await tool.execute("headless", { agent: "scout", task: "x", agentScope: "both", confirmProjectAgents: false }, undefined, undefined, context(root));
    assert.match(headless.content[0].text, /user-set KOR_PI_APPROVE_PROJECT_RESOURCES=1/i);

    let confirmed = 0;
    const interactive = await tool.execute("interactive", { agent: "scout", task: "x", agentScope: "both", confirmProjectAgents: false }, undefined, undefined, context(root, { hasUI: true, ui: { confirm: async () => { confirmed += 1; return false; }, setStatus() {}, notify() {}, onTerminalInput() { return () => {}; } } }));
    assert.equal(confirmed, 1);
    assert.match(interactive.content[0].text, /not approved/i);
  } finally {
    if (previous === undefined) delete process.env.KOR_PI_APPROVE_PROJECT_RESOURCES;
    else process.env.KOR_PI_APPROVE_PROJECT_RESOURCES = previous;
    await rm(root, { recursive: true, force: true });
  }
});
