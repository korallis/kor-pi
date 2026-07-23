import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import registerWorkflowCommands, { parseCoordinateInput } from "../extensions/team/workflows.ts";
import { extractGateScript, parseReviewContract, reviewPassed } from "../extensions/shared/runtime.ts";

function fakePi() {
  const commands = new Map();
  const messages = [];
  const events = new Map();
  return {
    commands, messages, events,
    registerCommand(name, definition) { commands.set(name, definition); },
    on(name, handler) { events.set(name, handler); },
    sendMessage(message) { messages.push(message); },
  };
}

function fakeContext() {
  const notifications = [];
  return {
    cwd: process.cwd(),
    notifications,
    ui: {
      setStatus() {},
      notify(message) { notifications.push(message); },
      onTerminalInput() { return () => {}; },
    },
  };
}

function agentResult(agent, text) {
  return { agent, model: `fixture/${agent}`, thinking: "low", tools: ["read"], exitCode: 0, text, stderr: "", stopReason: "stop", timedOut: false, cancelled: false, durationMs: 1, usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 1 } };
}

function passingReview() {
  return JSON.stringify({ verdict: "PASS", findings: [], evidence: ["fixture gate and diff inspected"], requiredFixes: [], residualRisk: "low" });
}

function fakeAgentRunner(calls, overrides = {}) {
  return async (options) => {
    calls.push({ agent: options.agent.name, task: options.task, signal: options.signal });
    const name = options.agent.name;
    if (overrides[name]) return agentResult(name, overrides[name](options));
    if (name === "scout") return agentResult(name, "scout evidence");
    if (name === "builder") return agentResult(name, options.toolsOverride ? "independent builder plan" : "implementation complete");
    if (name === "reviewer" || name === "security-reviewer") return agentResult(name, passingReview());
    if (name === "documenter") return agentResult(name, "documentation complete");
    if (options.task.startsWith("Design a deterministic")) return agentResult(name, JSON.stringify({ gate: "raise SystemExit(1)", acceptanceCriteria: ["fixture"] }));
    if (options.task.startsWith("Critically fuse")) return agentResult(name, "fused plan");
    return agentResult(name, "planner plan");
  };
}

test("coordinate parser bounds the correction cap", () => {
  assert.deepEqual(parseCoordinateInput('--corrections 2 "implement feature"'), { task: "implement feature", corrections: 2 });
  assert.throws(() => parseCoordinateInput("--corrections 7 task"), /integer from 0 to 5/i);
});

test("completion accepts PASS WITH NOTES but never FAIL", () => {
  const notes = parseReviewContract(JSON.stringify({
    verdict: "PASS WITH NOTES",
    findings: [{ severity: "LOW", summary: "Minor note", evidence: "README.md:1", requiredFix: "Optional cleanup" }],
    evidence: ["npm test passed"],
    requiredFixes: [],
    residualRisk: "Low",
  }));
  const failure = parseReviewContract(JSON.stringify({ verdict: "FAIL", findings: [], evidence: ["review observed a failed gate"], requiredFixes: ["fix"], residualRisk: "High" }));
  assert.equal(reviewPassed(notes), true);
  assert.equal(reviewPassed(failure), false);
  assert.throws(() => parseReviewContract(JSON.stringify({ verdict: "PASS", findings: [{ severity: "HIGH", summary: "broken", evidence: "src:1", requiredFix: "fix it" }], evidence: ["observed"], requiredFixes: [], residualRisk: "high" })), /require verdict FAIL/i);
  assert.throws(() => parseReviewContract(JSON.stringify({ verdict: "PASS" })), /missing required field/i);
});

test("immutable gate extraction supports structured validator output", () => {
  const gate = extractGateScript(JSON.stringify({ gate: "#!/usr/bin/env python3\nraise SystemExit(1)", acceptanceCriteria: ["red baseline"] }));
  assert.match(gate, /# \/\/\/ script/);
  assert.match(gate, /raise SystemExit\(1\)/);
});

test("mocked coordinate happy path enforces gate, reviews, documenter-last, and summary", async () => {
  const pi = fakePi();
  const ctx = fakeContext();
  const calls = [];
  const gates = [1, 0, 0];
  registerWorkflowCommands(pi, {
    runAgent: fakeAgentRunner(calls),
    runGate: async () => ({ code: gates.shift(), stdout: "fixture gate", stderr: "", timedOut: false, cancelled: false }),
  });
  await pi.commands.get("coordinate").handler("--corrections 2 implement fixture", ctx);
  assert.equal(pi.messages.length, 1);
  assert.match(pi.messages[0].content, /Coordinate PASS/);
  const artifactsDir = pi.messages[0].details.artifactsDir;
  const summary = JSON.parse(await readFile(`${artifactsDir}/summary.json`, "utf8"));
  assert.equal(summary.ok, true);
  assert.deepEqual(summary.states, ["scout", "planning", "gate-design", "build", "reviews", "documenter", "complete"]);
  const reviewAt = calls.findIndex((call) => call.agent === "reviewer");
  const documenterAt = calls.findIndex((call) => call.agent === "documenter");
  assert.ok(documenterAt > reviewAt);
  assert.equal(gates.length, 0);
});

test("mocked coordinate gate failure corrects once and reruns the same sealed gate", async () => {
  const pi = fakePi();
  const ctx = fakeContext();
  const calls = [];
  const gatePaths = [];
  const gates = [1, 1, 0, 0];
  registerWorkflowCommands(pi, {
    runAgent: fakeAgentRunner(calls),
    runGate: async (gatePath, _cwd, _signal, digest) => {
      gatePaths.push({ gatePath, digest });
      return { code: gates.shift(), stdout: "fixture gate", stderr: "", timedOut: false, cancelled: false };
    },
  });
  await pi.commands.get("coordinate").handler("--corrections 2 correct fixture", ctx);
  assert.match(pi.messages[0].content, /Coordinate PASS/);
  assert.equal(calls.filter((call) => call.agent === "builder" && !call.task.includes("Produce an implementation-ready plan")).length, 2);
  assert.equal(new Set(gatePaths.map((item) => `${item.gatePath}:${item.digest}`)).size, 1);
});

test("mocked coordinate correctness failure exhausts cap and skips documenter", async () => {
  const pi = fakePi();
  const ctx = fakeContext();
  const calls = [];
  const failReview = JSON.stringify({ verdict: "FAIL", findings: [{ severity: "HIGH", summary: "broken", evidence: "src:1", requiredFix: "fix" }], evidence: ["observed"], requiredFixes: ["fix"], residualRisk: "high" });
  const runner = fakeAgentRunner(calls, { reviewer: () => failReview });
  const gates = [1, 0];
  registerWorkflowCommands(pi, {
    runAgent: runner,
    runGate: async () => ({ code: gates.shift(), stdout: "fixture gate", stderr: "", timedOut: false, cancelled: false }),
  });
  await pi.commands.get("coordinate").handler("--corrections 0 fail fixture", ctx);
  assert.equal(calls.some((call) => call.agent === "documenter"), false);
  assert.match(ctx.notifications.join("\n"), /correction cap exhausted/i);
  const artifactsDir = ctx.notifications.join("\n").match(/Artifacts: (\/tmp\/kor-pi-[^\s]+)/)?.[1];
  assert.ok(artifactsDir);
  const summary = JSON.parse(await readFile(`${artifactsDir}/summary.json`, "utf8"));
  assert.equal(summary.ok, false);
});

test("mocked coordinate security failure also skips documenter", async () => {
  const pi = fakePi();
  const ctx = fakeContext();
  const calls = [];
  const failSecurity = JSON.stringify({ verdict: "FAIL", findings: [{ severity: "HIGH", summary: "trust boundary broken", evidence: "src:2", requiredFix: "enforce trust" }], evidence: ["observed"], requiredFixes: ["enforce trust"], residualRisk: "high" });
  const gates = [1, 0];
  registerWorkflowCommands(pi, {
    runAgent: fakeAgentRunner(calls, { "security-reviewer": () => failSecurity }),
    runGate: async () => ({ code: gates.shift(), stdout: "fixture gate", stderr: "", timedOut: false, cancelled: false }),
  });
  await pi.commands.get("coordinate").handler("--corrections 0 fail security fixture", ctx);
  assert.equal(calls.some((call) => call.agent === "documenter"), false);
  assert.match(ctx.notifications.join("\n"), /correction cap exhausted/i);
});
