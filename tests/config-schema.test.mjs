import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { DEFAULT_CONFIG_PATH, discoverAgents, validateConfig, validateEffectiveConfig } from "../extensions/config.ts";

test("version-2 profile schema accepts exactly sota/workhorse and rejects role models", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_CONFIG_PATH, "utf8"));
  assert.equal(validateConfig(defaults, DEFAULT_CONFIG_PATH, { partial: false }).version, 2);
  assert.deepEqual(Object.keys(defaults.profiles).sort(), ["sota", "workhorse"]);
  assert.equal(defaults.profiles.sota.architect.model, "claude-agent-sdk/claude-fable-5");
  assert.equal(defaults.profiles.workhorse.architect.model, "xai/grok-4.5");
  assert.equal(defaults.profiles.workhorse.builder.model, "openai-codex/gpt-5.6-terra");
  assert.throws(() => validateConfig({ version: 2, roles: { scout: { model: "x/y" } } }, "bad", { partial: true }), /forbidden/);
  assert.throws(() => validateConfig({ version: 1, roles: {} }, "old", { partial: true }), /migrate/);
});

test("Grok registry thinking ceiling rejects xhigh", () => {
  assert.throws(() => validateConfig({ version: 2, profiles: { workhorse: { architect: { model: "xai/grok-4.5", thinking: "xhigh" }, builder: { model: "openai-codex/gpt-5.6-terra", thinking: "high" } } } }, "grok", { partial: true }), /thinking ceiling/);
});

test("agent capability ceilings preserve reviewer bash but no scout/planner shell", () => {
  const agents = new Map(discoverAgents(process.cwd()).agents.map((agent) => [agent.name, agent]));
  assert.equal(agents.get("reviewer").tools.includes("bash"), true);
  assert.equal(agents.get("security-reviewer").tools.includes("bash"), true);
  assert.equal(agents.get("scout").tools.includes("bash"), false);
  assert.equal(agents.get("planner").tools.includes("bash"), false);
});

test("cross-family validation rejects identical and shipped same-family pairs", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_CONFIG_PATH, "utf8"));
  defaults.profiles.sota.builder = { ...defaults.profiles.sota.architect };
  assert.throws(() => validateEffectiveConfig(defaults, "family-test", "package"), /identical/);
});
