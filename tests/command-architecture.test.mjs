import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { providerExtensionPath } from "../extensions/kernel/index.ts";

const commands = await readFile(new URL("../extensions/commands.ts", import.meta.url), "utf8");
const bootstrap = await readFile(new URL("../extensions/kor-pi.ts", import.meta.url), "utf8");
const kernel = await readFile(new URL("../extensions/kernel/index.ts", import.meta.url), "utf8");

test("one bootstrap registers every standalone focused and team command", () => {
  for (const name of ["kor-profile","kor-routes","kor-doctor","kor-config","scout","plan","build","review","security","document","parallel","debate","coordinate","team","opinion","fusion","auto-validate"]) {
    assert.match(commands, new RegExp(`registerCommand\\(\\"${name}\\"|command\\(\\"${name}\\"|focused\\(\\"${name}\\"`));
  }
  assert.match(bootstrap, /registerFlag\("kor-profile"/);
  assert.match(commands, /KOR_PI_APPROVE_PROJECT_RESOURCES/);
});

test("fusion kernel owns child creation, retry, call budget, writer lock, and envelope", () => {
  assert.match(kernel, /from "node:child_process"/);
  assert.match(kernel, /exactly one retry/);
  assert.match(kernel, /model-call budget exhausted/);
  assert.match(kernel, /concurrent writer overlap rejected/);
  assert.match(kernel, /authoritativeEnvelope/);
  assert.doesNotMatch(commands, /node:child_process/);
});

test("doctor and kernel share provider extension discovery", () => {
  assert.match(providerExtensionPath("claude-agent-sdk"), /claude-agent-sdk-pi\/index\.ts$/);
  assert.match(providerExtensionPath("claude-bridge"), /pi-claude-bridge\/src\/index\.ts$/);
  assert.equal(providerExtensionPath("xai"), undefined);
  assert.match(commands, /providerExtensionPath\(provider\)/);
});

test("coordinate orders gate before reviews and documenter after passing envelopes", () => {
  const gate = commands.indexOf("runGatedWrite");
  const review = commands.indexOf("runReviewPair", gate);
  const documenter = commands.indexOf("runFusedDocumentation", review);
  assert.ok(gate > 0 && review > gate && documenter > review);
  assert.match(commands, /correction cap exhausted/);
  assert.match(commands, /documentation skipped/);
});
