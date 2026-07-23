import assert from "node:assert/strict";
import { access, chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { MAX_CAPTURE_BYTES, runProcess, runUvGate, sealArtifact, Semaphore } from "../extensions/kernel/index.ts";

test("timeout and cancel terminate physical child work", async () => {
  const timeout = await runProcess(process.execPath, ["-e", "setTimeout(()=>{},10000)"], { cwd: process.cwd(), timeoutMs: 30 });
  assert.equal(timeout.timedOut, true);
  const controller = new AbortController(); setTimeout(() => controller.abort(), 30);
  const cancel = await runProcess(process.execPath, ["-e", "setTimeout(()=>{},10000)"], { cwd: process.cwd(), timeoutMs: 5000, signal: controller.signal });
  assert.equal(cancel.cancelled, true);
});

test("cancellation kills descendant/grandchild process tree", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kor-cancel-")); const marker = path.join(root, "survived");
  const grandchild = `setTimeout(()=>require('node:fs').writeFileSync(${JSON.stringify(marker)},'bad'),300)`;
  const parent = `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(grandchild)}],{stdio:'ignore'});setTimeout(()=>{},10000)`;
  try { await runProcess(process.execPath, ["-e", parent], { cwd: root, timeoutMs: 30 }); await new Promise((r) => setTimeout(r, 400)); await assert.rejects(access(marker)); }
  finally { await rm(root, { recursive: true, force: true }); }
});

test("a successful parent cannot leave a background descendant running", async () => {
  if (process.platform === "win32") return;
  const root = await mkdtemp(path.join(os.tmpdir(), "kor-residual-child-")); const marker = path.join(root, "survived");
  const grandchild = `setTimeout(()=>require('node:fs').writeFileSync(${JSON.stringify(marker)},'bad'),300)`;
  const parent = `require('node:child_process').spawn(process.execPath,['-e',${JSON.stringify(grandchild)}],{stdio:'ignore'}).unref();`;
  try { assert.equal((await runProcess(process.execPath, ["-e", parent], { cwd: root, timeoutMs: 5_000 })).code, 0); await new Promise((resolve) => setTimeout(resolve, 400)); await assert.rejects(access(marker)); }
  finally { await rm(root, { recursive: true, force: true }); }
});

test("child output is bounded while streams continue to drain", async () => {
  const bytes = MAX_CAPTURE_BYTES + 1024;
  const result = await runProcess(process.execPath, ["-e", `process.stdout.write("x".repeat(${bytes}));process.stderr.write("y".repeat(${bytes}))`], { cwd: process.cwd(), timeoutMs: 30_000 });
  assert.equal(result.code, 0);
  assert.match(result.stdout, /output truncated at 8 MiB/); assert.match(result.stderr, /output truncated at 8 MiB/);
  assert.ok(Buffer.byteLength(result.stdout) < bytes); assert.ok(Buffer.byteLength(result.stderr) < bytes);
});

test("physical concurrency semaphore enforces budget bound", async () => {
  const semaphore = new Semaphore(2); let active = 0; let peak = 0;
  await Promise.all([1,2,3,4].map(async () => { const release = await semaphore.acquire(); active++; peak = Math.max(peak, active); await new Promise((r) => setTimeout(r, 10)); active--; release(); }));
  assert.equal(peak, 2);
});

test("immutable gate seal passes unchanged and rejects tampering", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "kor-seal-")); const gate = path.join(root, "gate.py");
  try {
    await writeFile(gate, "# /// script\n# requires-python = \">=3.11\"\n# dependencies = []\n# ///\nraise SystemExit(0)\n", { mode: 0o600 });
    const digest = await sealArtifact(gate); assert.equal((await runUvGate(gate, root, undefined, digest)).code, 0);
    await chmod(gate, 0o600); await writeFile(gate, "raise SystemExit(1)\n"); await assert.rejects(runUvGate(gate, root, undefined, digest), /integrity/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
