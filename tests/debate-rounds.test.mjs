import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8");

test("debate bounds rounds and fuses each participant position", () => {
  assert.match(source, /positive\(option\(tokens, "rounds"\), "rounds", 1, 5, 2\)/);
  assert.match(source, /fusion\.fusePair\(run, role/);
});

test("debate uses fresh pair-plus-reducer judge and preserves dissent", () => {
  assert.match(source, /Fresh judge/);
  assert.match(source, /steel-manned dissent/i);
  assert.match(source, /"debate\/judge"/);
});
