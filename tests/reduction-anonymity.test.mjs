import assert from "node:assert/strict";
import test from "node:test";
import {
  agreementSignal,
  parseFusionHeader,
  reducerOrder,
} from "../extensions/kernel/intelligence.ts";

test("reducer order is deterministic per run id and swaps across seeds", () => {
  const first = reducerOrder("run-aaa", "scout");
  const again = reducerOrder("run-aaa", "scout");
  assert.deepEqual(first, again);
  assert.ok(first[0] === "a" || first[0] === "b");
  const orders = new Set();
  for (let index = 0; index < 40; index += 1) orders.add(reducerOrder(`run-${index}`, "scout").join(""));
  assert.ok(orders.has("ab") && orders.has("ba"), "seed space must produce both A/B orders");
});

test("agreement signal escalates on divergence and calms on overlap", () => {
  const high = agreementSignal(
    "Touch extensions/kernel/index.ts and extensions/commands.ts for fusion.",
    "Edit extensions/kernel/index.ts plus extensions/commands.ts in the fusion path.",
  );
  const low = agreementSignal(
    "Only look at agents/scout.md breadth inventory.",
    "Deep-trace src/auth/session.ts refreshToken handling exclusively.",
  );
  assert.equal(high.highAgreement, true);
  assert.equal(low.highAgreement, false);
});

test("fusion header parse fails closed without structured JSON", () => {
  assert.throws(() => parseFusionHeader("just a narrative with no header"), /malformed fusion header/);
  const parsed = parseFusionHeader('{"consensus":2,"conflicts":[{"topic":"t","resolution":"r","evidence":"e"}],"aOnly":1,"bOnly":0,"discarded":[]}\n\nFinal result');
  assert.equal(parsed.summary.consensus, 2);
  assert.match(parsed.narrative, /Final result/);
});

test("kernel reducePair prompt contract strips model labels", async () => {
  const source = await import("node:fs/promises").then((fs) => fs.readFile(new URL("../extensions/kernel/index.ts", import.meta.url), "utf8"));
  assert.match(source, /\[SOURCE A\]/);
  assert.match(source, /\[SOURCE B\]/);
  assert.doesNotMatch(source, /\[ARCHITECT \$\{pair\.architect\.model\}\]/);
  assert.match(source, /parseFusionHeader/);
  assert.match(source, /anonymized: true/);
});
