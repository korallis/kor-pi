import assert from "node:assert/strict";
import test from "node:test";
import { extractClaims, parseClaimVerdicts } from "../extensions/kernel/index.ts";

test("extractClaims reads numbered CLAIM lines", () => {
  const text = [
    "Summary",
    "3. Validation commands with pass/fail results",
    "1. CLAIM: `bun run test` exits 0 (tests pass)",
    "2. CLAIM: typecheck is clean",
  ].join("\n");
  const claims = extractClaims(text);
  assert.equal(claims.length, 2);
  assert.equal(claims[0].command, "bun run test");
});

test("parseClaimVerdicts fails closed on garbage", () => {
  assert.throws(() => parseClaimVerdicts("nope"), /JSON array/);
  const verdicts = parseClaimVerdicts('[{"claim":"tests pass","verdict":"REFUTED","evidence":"exit 1"}]');
  assert.equal(verdicts[0].verdict, "REFUTED");
});

test("coordinate and auto-validate insert verify-claims", async () => {
  const commands = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8"));
  const kernel = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../extensions/kernel/index.ts", import.meta.url), "utf8"));
  assert.match(kernel, /async verifyClaims/);
  assert.match(commands, /verifyClaims/);
  assert.match(commands, /REFUTED/);
});
