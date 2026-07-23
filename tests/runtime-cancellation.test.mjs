import assert from "node:assert/strict";
import { access, chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { gateHarnessError, mapWithConcurrencyLimit, runProcess, runUvGate, sealArtifact } from "../extensions/shared/runtime.ts";

test("child timeout terminates a long-running process", async () => {
  const result = await runProcess(process.execPath, ["-e", "setTimeout(() => {}, 10_000)"], {
    cwd: process.cwd(),
    timeoutMs: 40,
  });
  assert.equal(result.timedOut, true);
  assert.equal(result.code, 124);
});

test("cancellation propagates to the spawned process tree", async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 40);
  const result = await runProcess(process.execPath, ["-e", "setTimeout(() => {}, 10_000)"], {
    cwd: process.cwd(),
    timeoutMs: 5_000,
    signal: controller.signal,
  });
  assert.equal(result.cancelled, true);
  assert.equal(result.code, 130);
});

test("concurrency limiter never exceeds its configured bound", async () => {
  let active = 0;
  let peak = 0;
  const output = await mapWithConcurrencyLimit([1, 2, 3, 4, 5], 2, async (value) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 15));
    active -= 1;
    return value * 2;
  });
  assert.equal(peak, 2);
  assert.deepEqual(output, [2, 4, 6, 8, 10]);
});

test("process-tree cancellation prevents a grandchild from surviving", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kor-pi-tree-cancel-"));
  const marker = path.join(root, "survived");
  const grandchild = `setTimeout(() => require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'bad'), 350)`;
  const parent = `require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(grandchild)}], {stdio:'ignore'}); setTimeout(() => {}, 10000)`;
  try {
    const result = await runProcess(process.execPath, ["-e", parent], { cwd: root, timeoutMs: 50 });
    assert.equal(result.timedOut, true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    await assert.rejects(access(marker));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("sealed gate snapshots execute successfully while tampering fails closed", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kor-pi-gate-integrity-"));
  const gate = path.join(root, "gate.py");
  try {
    await writeFile(gate, "# /// script\n# requires-python = \">=3.11\"\n# dependencies = []\n# ///\nraise SystemExit(0)\n", { mode: 0o600 });
    const digest = await sealArtifact(gate);
    const pass = await runUvGate(gate, root, undefined, digest);
    assert.equal(pass.code, 0);
    await chmod(gate, 0o600);
    await writeFile(gate, "raise SystemExit(1)\n");
    await assert.rejects(runUvGate(gate, root, undefined, digest), /integrity failure/i);
    assert.match(gateHarnessError({ code: 127, stdout: "", stderr: "spawn ENOENT", timedOut: false, cancelled: false }), /could not execute/i);
    assert.match(gateHarnessError({ code: 124, stdout: "", stderr: "", timedOut: true, cancelled: false }), /timed out/i);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
