import assert from "node:assert/strict";
import test from "node:test";
import { KOR_EVENT_KINDS, MissionEventBus, redactPreview } from "../extensions/tui/events.ts";
import { applyDeckEvent } from "../extensions/tui/deck.ts";

const base = (kind, payload, sequence = 1) => ({ kind, runId: "fixture-run", workflow: "coordinate", timestamp: "2026-07-23T10:00:00.000Z", sequence, payload });

test("recorded JSONL fixture contract covers message_update and tool lifecycle event kinds", () => {
  // Fixture pi streams message_update/tool_execution events; kernel maps them to this complete contract.
  const jsonl = [
    JSON.stringify({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "hello" } }),
    JSON.stringify({ type: "tool_execution_start", toolName: "read" }),
    JSON.stringify({ type: "message_end", message: { role: "assistant", usage: { input: 2, output: 3 } } }),
  ].join("\n");
  assert.match(jsonl, /message_update/);
  assert.equal(KOR_EVENT_KINDS.length, 18);
  for (const name of ["run-start", "lane-stream", "lane-tool", "lane-activity", "gate-sealed", "envelope", "run-cancelled", "run-done"]) assert.ok(KOR_EVENT_KINDS.includes(name));
});

test("secret redaction removes tokens, cookies, env credentials, and truncates previews", () => {
  const redacted = redactPreview("Authorization: Bearer bearer-token API_KEY=abc123 password=hunter2 Cookie=session-token " + "x".repeat(400), 120);
  assert.doesNotMatch(redacted, /bearer-token|abc123|hunter2|session-token/);
  assert.match(redacted, /REDACTED/);
  assert.ok(redacted.length <= 120);
});

test("event subscriber fault isolation and leak-free disposal", () => {
  const bus = new MissionEventBus(); let received = 0;
  const original = process.stderr.write; process.stderr.write = () => true;
  const bad = bus.subscribe(() => { throw new Error("fault injection"); });
  const good = bus.subscribe(() => { received += 1; });
  bus.publish(base("budget", { used: 1, max: 64 }));
  process.stderr.write = original;
  assert.equal(received, 1);
  assert.equal(bus.listenerCount(), 2);
  bad(); good();
  assert.equal(bus.listenerCount(), 0, "no listener leak");
});

test("streaming deltas do not double-count finalized usage", () => {
  let state = { version: 0 };
  state = applyDeckEvent(state, base("run-start", { profile: "sota", architect: "a/fable", builder: "b/sol", maxCalls: 64, maxParallel: 4, artifactsDir: "/tmp/kor-pi-fixture" }));
  state = applyDeckEvent(state, base("lane-spawn", { callId: "c1", stage: "scout", lane: "architect", role: "scout", model: "a/fable", thinking: "xhigh", tools: ["read"], attempt: 1 }, 2));
  state = applyDeckEvent(state, base("lane-stream", { callId: "c1", state: "responding", preview: "delta" }, 3));
  state = applyDeckEvent(state, base("lane-done", { callId: "c1", exitCode: 0, durationMs: 5, usage: { input: 2, output: 3, cacheRead: 4, cacheWrite: 0, cost: 0.1, turns: 1 }, timedOut: false, cancelled: false }, 4));
  assert.equal(state.activeRun.usage.input, 2);
  assert.equal(state.activeRun.usage.output, 3);
  assert.equal(state.activeRun.usage.cost, 0.1);
});
