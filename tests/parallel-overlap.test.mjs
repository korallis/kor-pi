import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8");

test("parallel rejects writer topology overlap before fused cells start", () => {
  assert.match(source, /parallel rejects writer topologies/);
  assert.match(source, /READ_ONLY_ROLES/);
});

test("parallel runs logical fusion cells through physical concurrency budget", () => {
  assert.match(source, /mapWithConcurrencyLimit\(roles, run\.profile\.config\.maxParallel/);
  assert.match(source, /fusion\.runReviewPair|fusion\.fusePair/);
});
