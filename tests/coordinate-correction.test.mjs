import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8");

test("coordinate uses one shared correction cap for gate and review failures", () => {
  assert.match(source, /const cap = positive/);
  assert.match(source, /corrections >= cap/);
  assert.match(source, /gate-review-correction/);
});

test("coordinate completion accepts PASS WITH NOTES and skips documenter on failure", () => {
  assert.match(source, /PASSING_VERDICTS/);
  assert.match(source, /reviewPassed\(correctness\.envelope\)/);
  assert.match(source, /documentation: "skipped unless prior stages passed"/);
});
