import assert from "node:assert/strict";
import test from "node:test";
import { assertToolSubset, migrateV1, validateConfig } from "../extensions/config.ts";

test("explicit version-1 migration maps planner/builder and reports discarded routes", () => {
  const old = { version: 1, roles: {
    planner: { model: "claude-agent-sdk/claude-fable-5", thinking: "xhigh", tools: ["read"] },
    builder: { model: "openai-codex/gpt-5.6-sol", thinking: "xhigh" },
    scout: { model: "legacy/cheap", tools: ["read"] },
  } };
  const migrated = migrateV1(old);
  assert.equal(migrated.config.version, 2);
  assert.equal(migrated.config.profiles.sota.architect.model, old.roles.planner.model);
  assert.deepEqual(migrated.config.roles.planner.tools, ["read"]);
  assert.ok(migrated.discarded.includes("roles.scout.model"));
});

test("project config trust rejects profile model redefinition and capability escalation", () => {
  assert.throws(() => validateConfig({ version: 2, profiles: {} }, ".pi/kor-pi.json", { partial: true, project: true }), /cannot redefine profile models/);
  assert.throws(() => assertToolSubset("scout", ["read", "write"], ["read"], "project"), /capability escalation/);
});
