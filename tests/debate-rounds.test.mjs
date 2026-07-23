import assert from "node:assert/strict";
import test from "node:test";
import registerWorkflowCommands, { parseDebateInput } from "../extensions/team/workflows.ts";

test("debate defaults to two adversarial participants and two rounds", () => {
  const parsed = parseDebateInput("choose a queue architecture");
  assert.deepEqual(parsed.agents, ["planner", "security-reviewer"]);
  assert.equal(parsed.rounds, 2);
  assert.equal(parsed.topic, "choose a queue architecture");
});

test("debate accepts bounded rounds for a fresh judge workflow", () => {
  const parsed = parseDebateInput('--agents planner,reviewer,security-reviewer --rounds=3 "choose storage"');
  assert.equal(parsed.rounds, 3);
  assert.equal(parsed.agents.length, 3);
  assert.throws(() => parseDebateInput("--rounds 9 invalid"), /integer from 1 to 5/i);
  assert.throws(() => parseDebateInput("--agents planner only one"), /at least two unique/i);
});

test("mocked debate orders rounds through complete artifacts and uses a fresh judge", async () => {
  const commands = new Map();
  const messages = [];
  const calls = [];
  const pi = { registerCommand(name, definition) { commands.set(name, definition); }, on() {}, sendMessage(message) { messages.push(message); } };
  const ctx = { cwd: process.cwd(), ui: { setStatus() {}, notify() {}, onTerminalInput() { return () => {}; } } };
  const runAgent = async (options) => {
    calls.push({ agent: options.agent.name, task: options.task });
    const judge = options.task.startsWith("You are a fresh read-only judge");
    const text = judge
      ? JSON.stringify({ verdict: "choose A", supportingEvidence: ["artifact"], rejectedAlternatives: ["B"], dissent: "B is reversible", risks: ["uncertainty"], nextStep: "trial" })
      : `${options.agent.name} position`;
    return { agent: options.agent.name, model: `fixture/${options.agent.name}`, thinking: "low", tools: ["read"], exitCode: 0, text, stderr: "", stopReason: "stop", timedOut: false, cancelled: false, durationMs: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 1 } };
  };
  registerWorkflowCommands(pi, { runAgent, runGate: async () => { throw new Error("unused"); } });
  await commands.get("debate").handler("--rounds 2 choose architecture", ctx);
  assert.equal(messages.length, 1);
  const secondRound = calls.filter((call) => !call.task.startsWith("You are a fresh") && call.task.includes("prior-round artifact"));
  assert.equal(secondRound.length, 2);
  assert.ok(secondRound.every((call) => /\/tmp\/kor-pi-.*debate-round-1\.md/.test(call.task)));
  const judge = calls.at(-1);
  assert.match(judge.task, /debate-round-1\.md/);
  assert.match(judge.task, /debate-round-2\.md/);
});
