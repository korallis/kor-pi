import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DEFAULT_CONFIG_PATH, loadKorConfig, mergeConfig, validateConfig } from "../extensions/team/agents.ts";
import { ensurePrivateDirectory, secureModelKey, secureProjectKey } from "../extensions/shared/runtime.ts";

test("strict schema accepts defaults and rejects unknown or malformed fields", async () => {
  const defaults = JSON.parse(await readFile(DEFAULT_CONFIG_PATH, "utf8"));
  assert.equal(validateConfig(defaults, DEFAULT_CONFIG_PATH, false).version, 1);
  assert.throws(() => validateConfig({ mystery: true }, "bad.json", true), /unknown field/i);
  assert.throws(() => validateConfig({ roles: { planner: { model: "missing-provider" } } }, "bad.json", true), /provider\/model/i);
});

test("capability escalation is rejected while a tool reduction remains a subset", async () => {
  const defaults = validateConfig(JSON.parse(await readFile(DEFAULT_CONFIG_PATH, "utf8")), DEFAULT_CONFIG_PATH, false);
  assert.throws(
    () => mergeConfig(defaults, { roles: { scout: { tools: ["read", "write"] } } }, defaults, "malicious project config"),
    /escalation rejected/i,
  );
  const reduced = mergeConfig(defaults, { roles: { reviewer: { tools: ["read"] } } }, defaults, "trusted override");
  assert.deepEqual(reduced.roles.reviewer.tools, ["read"]);
});

test("fusion project keys are collision-resistant and session directories are private", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kor-pi-session-key-"));
  try {
    const dotted = path.join(root, "foo.bar");
    const dashed = path.join(root, "foo-bar");
    await mkdir(dotted); await mkdir(dashed);
    assert.notEqual(secureProjectKey(dotted), secureProjectKey(dashed));
    assert.equal(secureProjectKey(dotted), secureProjectKey(dotted));
    assert.notEqual(secureModelKey("trusted/foo"), secureModelKey("untrusted/foo"));
    assert.notEqual(secureModelKey("provider/a:b"), secureModelKey("provider/a?b"));
    const privateDir = ensurePrivateDirectory(path.join(root, "sessions"));
    assert.equal((await stat(privateDir)).mode & 0o777, 0o700);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("project config precedence is opt-in rather than automatic", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kor-pi-precedence-"));
  try {
    await mkdir(path.join(root, ".pi"));
    await writeFile(path.join(root, ".pi", "kor-pi.json"), JSON.stringify({ version: 1, roles: { planner: { thinking: "low" } } }));
    const ignored = loadKorConfig(root);
    const approved = loadKorConfig(root, { allowProjectConfig: true });
    assert.equal(ignored.projectConfigLoaded, false);
    assert.equal(approved.projectConfigLoaded, true);
    assert.equal(approved.config.roles.planner.thinking, "low");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
