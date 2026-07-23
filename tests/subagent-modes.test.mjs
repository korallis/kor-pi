import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8");

test("typed subagent single/parallel/chain return fused logical role results", () => {
  assert.match(source, /provide exactly one single, parallel, or chain mode/);
  assert.match(source, /await fusion\.fusePair/);
  assert.match(source, /replace\(\/\\\{previous\\\}\/g/);
});

test("typed tool exposes no lane, model, topology, or solo bypass parameter", () => {
  const schema = source.slice(source.indexOf("const ToolTask"), source.indexOf("pi.registerTool", source.indexOf("const ToolTask")) + 800);
  assert.doesNotMatch(schema, /soloMode|lane:|model:|topology:/);
  assert.match(source, /project resources require Pi project trust/);
});
