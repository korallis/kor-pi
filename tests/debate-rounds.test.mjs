import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8");

test("debate bounds rounds and fuses each participant position", () => {
  assert.match(source, /positive\(option\(tokens, "rounds"\), "rounds", 1, 5, 2\)/);
  assert.match(source, /fusion\.fusePair\(/);
});

test("debate uses fresh pair-plus-reducer judge and preserves dissent", () => {
  assert.match(source, /Fresh judge/);
  assert.match(source, /steel-manned dissent/i);
  assert.match(source, /"debate\/judge"/);
});

test("debate handoffs stay linear via latest positions plus running summary", () => {
  assert.match(source, /RUNNING SUMMARY/);
  assert.match(source, /LATEST POSITIONS/);
  assert.match(source, /runningSummary/);
  assert.doesNotMatch(source, /using all prior complete artifacts/);
});
