import assert from "node:assert/strict";
import test from "node:test";
import { resolveRunProfile } from "../extensions/config.ts";

test("profile precedence: session beats startup and environment", () => {
  const previous = process.env.KOR_PI_PROFILE;
  process.env.KOR_PI_PROFILE = "workhorse";
  try {
    const resolved = resolveRunProfile(process.cwd(), { startupProfile: "workhorse", sessionProfile: "sota" });
    assert.equal(resolved.name, "sota");
    assert.equal(resolved.selectionSource, "session /kor-profile");
    assert.equal(resolved.architect.model, "claude-agent-sdk/claude-fable-5");
  } finally {
    if (previous === undefined) delete process.env.KOR_PI_PROFILE; else process.env.KOR_PI_PROFILE = previous;
  }
});

test("explicit lane flags beat selected workhorse profile atomically", () => {
  const resolved = resolveRunProfile(process.cwd(), { startupProfile: "workhorse", architectModel: "xai/grok-4.5", architectThinking: "high" });
  assert.equal(resolved.name, "workhorse");
  assert.equal(resolved.architect.model, "xai/grok-4.5");
  assert.equal(resolved.builder.model, "openai-codex/gpt-5.6-terra");
});
