import assert from "node:assert/strict";
import test from "node:test";
import registerWorkflowCommands, { assertNoOverlappingWriters, parseParallelInput, writeCapable } from "../extensions/team/workflows.ts";

const agent = (name, tools) => ({ name, tools, description: name, systemPrompt: "", source: "user", filePath: `${name}.md` });

test("parallel parser supports explicit agents and preserves the task", () => {
  const parsed = parseParallelInput('--agents scout,reviewer "inspect migration risk"');
  assert.deepEqual(parsed.agents, ["scout", "reviewer"]);
  assert.equal(parsed.task, "inspect migration risk");
});

test("parallel orchestration rejects overlapping write-capable agents", () => {
  const builder = agent("builder", ["read", "write", "edit"]);
  const documenter = agent("documenter", ["read", "write", "edit"]);
  assert.equal(writeCapable(builder), true);
  assert.throws(() => assertNoOverlappingWriters([builder, documenter]), /overlapping.*write-capable agent/i);
  assert.throws(() => assertNoOverlappingWriters([builder, agent("reviewer", ["read", "bash"])]), /shared-cwd/i);
  assert.doesNotThrow(() => assertNoOverlappingWriters([agent("scout", ["read"]), agent("reviewer", ["read", "bash"])]));
});

test("parallel command reduces shell-capable reviewers to read-only tools", async () => {
  const commands = new Map();
  const calls = [];
  const pi = { registerCommand(name, definition) { commands.set(name, definition); }, on() {}, sendMessage() {} };
  const ctx = { cwd: process.cwd(), ui: { setStatus() {}, notify() {}, onTerminalInput() { return () => {}; } } };
  const runAgent = async (options) => {
    calls.push(options);
    return { agent: options.agent.name, model: "fixture/model", thinking: "low", tools: [...options.toolsOverride], exitCode: 0, text: "ok", stderr: "", stopReason: "stop", timedOut: false, cancelled: false, durationMs: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 1 } };
  };
  registerWorkflowCommands(pi, { runAgent, runGate: async () => { throw new Error("unused"); } });
  await commands.get("parallel").handler("--agents reviewer,security-reviewer inspect", ctx);
  assert.equal(calls.length, 2);
  assert.ok(calls.every((call) => !call.toolsOverride.includes("bash") && call.toolsOverride.includes("read")));
});

test("escape cancellation reaches every active parallel child signal", async () => {
  const commands = new Map();
  const observedSignals = [];
  let terminalInput;
  const pi = { registerCommand(name, definition) { commands.set(name, definition); }, on() {}, sendMessage() {} };
  const ctx = { cwd: process.cwd(), ui: { setStatus() {}, notify() {}, onTerminalInput(listener) { terminalInput = listener; return () => {}; } } };
  const runAgent = (options) => new Promise((resolve) => {
    observedSignals.push(options.signal);
    options.signal.addEventListener("abort", () => resolve({ agent: options.agent.name, model: "fixture/model", thinking: "low", tools: ["read"], exitCode: 130, text: "", stderr: "cancelled", stopReason: "aborted", timedOut: false, cancelled: true, durationMs: 1, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 } }), { once: true });
  });
  registerWorkflowCommands(pi, { runAgent, runGate: async () => { throw new Error("unused"); } });
  const pending = commands.get("parallel").handler("--agents scout,planner cancel fixture", ctx);
  await new Promise((resolve) => setTimeout(resolve, 10));
  terminalInput("\u001b");
  await pending;
  assert.equal(observedSignals.length, 2);
  assert.ok(observedSignals.every((signal) => signal.aborted));
});
