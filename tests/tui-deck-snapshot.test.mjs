import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { applyDeckEvent, MissionDeck } from "../extensions/tui/deck.ts";

const theme = {
  fg: (_name, value) => value,
  bg: (_name, value) => value,
  bold: (value) => value,
};
const event = (kind, payload, sequence) => ({ kind, runId: "fixture", workflow: "coordinate", timestamp: new Date(1_700_000_000_000 + sequence).toISOString(), sequence, payload });

function coordinateFixture() {
  let state = { version: 0 };
  state = applyDeckEvent(state, event("run-start", { profile: "sota", architect: "claude/fable", builder: "openai/sol", maxCalls: 64, maxParallel: 4, artifactsDir: "/tmp/kor-pi-fixture" }, 1));
  state = applyDeckEvent(state, event("stage-start", { stage: "scout", role: "scout", topology: "fused-read" }, 2));
  state = applyDeckEvent(state, event("budget", { used: 2, max: 64 }, 3));
  state = applyDeckEvent(state, event("lane-spawn", { callId: "a", stage: "scout", lane: "architect", role: "scout", model: "claude/fable", thinking: "xhigh", tools: ["read"], attempt: 1 }, 4));
  state = applyDeckEvent(state, event("lane-spawn", { callId: "b", stage: "scout", lane: "builder", role: "scout", model: "openai/sol", thinking: "xhigh", tools: ["read"], attempt: 1 }, 5));
  state = applyDeckEvent(state, event("lane-stream", { callId: "a", state: "thinking", preview: "checking architecture" }, 6));
  state = applyDeckEvent(state, event("lane-tool", { callId: "b", phase: "start", label: "read extensions/kernel/index.ts" }, 7));
  state = applyDeckEvent(state, event("gate-sealed", { stage: "builder", digest: "abcdef0123456789" }, 8));
  state = applyDeckEvent(state, event("gate-run", { round: 0, phase: "baseline", color: "RED", exitCode: 1, digest: "abcdef0123456789" }, 9));
  state = applyDeckEvent(state, event("envelope", { stage: "review", verdict: "PASS WITH NOTES", blocker: 0, high: 0, medium: 1, low: 0, requiredFixes: 0 }, 10));
  return state;
}

test("coordinate live snapshot shows rail lanes gate envelope and usage", () => {
  const deck = new MissionDeck(theme); deck.setSnapshot(coordinateFixture());
  for (const width of [50, 80, 100, 120, 140, 220]) {
    const snapshot = deck.render(width);
    assert.match(snapshot.join("\n"), /KOR MISSION DECK/);
    assert.match(snapshot.join("\n"), /scout|fable|mapping|waiting/i);
    assert.match(snapshot.join("\n"), /RED/);
    assert.match(snapshot.join("\n"), /BLOCKER 0/);
    for (const line of snapshot) assert.ok(visibleWidth(line) <= width);
  }
});

test("focus cycles and compact/off modes render deterministically", () => {
  const deck = new MissionDeck(theme); deck.setSnapshot(coordinateFixture());
  deck.cycleFocus(); deck.setMode("compact");
  assert.ok(deck.render(120).length >= 2);
  deck.setMode("off"); assert.deepEqual(deck.render(120), []);
});

test("mission deck 2.0 shows model-first cards, fusion receipts, and overlay contract", async () => {
  let state = coordinateFixture();
  state = applyDeckEvent(state, event("lane-activity", { callId: "a", trail: [{ verb: "read", targets: ["extensions/kernel/index.ts"], count: 1, state: "done" }], phrase: "mapping the repository (breadth)" }, 11));
  state = applyDeckEvent(state, event("reduce-done", { stage: "scout", callId: "r1", ok: true, receipt: "⚗ scout fused: 9 consensus · 2 conflicts resolved · A-only 3 · B-only 1 · 0 discarded" }, 12));
  state = applyDeckEvent(state, event("lane-retry", { callId: "b", stage: "scout", attempt: 2 }, 13));
  const deck = new MissionDeck(theme); deck.setSnapshot(state);
  const wide = deck.render(140).join("\n");
  assert.match(wide, /fable|mapping the repository/i);
  assert.match(wide, /scout fused|⚗/);
  assert.match(wide, /⇥ focus/);
  deck.toggleOverlay();
  assert.match(deck.render(120).join("\n"), /Lane inspect/);
  const source = await readFile(new URL("../extensions/tui/deck.ts", import.meta.url), "utf8");
  assert.match(source, /setTimeout\([^]*250\)/);
  assert.match(source, /onTerminalInput/);
  assert.match(source, /cycleFocus/);
  assert.match(source, /clearInterval/);
  assert.match(source, /session_shutdown/);
  assert.match(source, /Escape cancellation/);
  assert.match(source, /fault isolation/);
  assert.match(source, /line logs/);
  assert.match(source, /\\u000b/);
});
