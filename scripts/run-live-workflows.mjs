import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FusionKernel, mapWithConcurrencyLimit, reviewPassed, runProcess, writeArtifact } from "../extensions/kernel/index.ts";

const repo = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const mode = process.argv[2] ?? "parallel";

async function parallel() {
  const kernel = new FusionKernel({ startupProfile: "sota" });
  const task = "Inspect package.json and config/defaults.json; report the one bootstrap and the two profile names with exact evidence.";
  const run = await kernel.createRun(repo, "live-parallel", task);
  try {
    const results = await mapWithConcurrencyLimit(["scout", "planner"], 2, (role) => kernel.fusePair(run, role, task, role));
    await kernel.finalize(run, true, { live: true, logicalCells: 2, physicalCalls: run.calls.length });
    console.log(`[LIVE PASS] parallel scout,planner — ${run.dir} — fused=${results.length}`);
  } catch (error) { await kernel.finalize(run, false, { live: true, error: String(error) }); throw error; }
}

async function debate() {
  const kernel = new FusionKernel({ startupProfile: "workhorse" });
  const topic = "Should kor-pi keep JSON versioned configuration rather than add YAML? Ground the decision in docs/fusionspec.md and repository behavior.";
  const run = await kernel.createRun(repo, "live-debate", topic); const history = [];
  try {
    for (let round = 1; round <= 2; round++) {
      const positions = await mapWithConcurrencyLimit(["planner", "security-reviewer"], 2, (role) => kernel.fusePair(run, role, `Round ${round}: ${topic}\nPrior complete fused positions:\n${history.join("\n\n")}`, `debate/round-${round}/${role}`));
      history.push(...positions.map((item) => item.fused.text));
    }
    const judge = await kernel.fusePair(run, "planner", `Fresh pair-plus-reducer judge. Decide while preserving steel-manned dissent.\n${history.join("\n\n")}`, "debate/judge");
    await kernel.finalize(run, true, { live: true, rounds: 2, participants: ["planner", "security-reviewer"], freshJudge: true });
    console.log(`[LIVE PASS] two-round debate — ${run.dir} — judge=${judge.fused.callId}`);
  } catch (error) { await kernel.finalize(run, false, { live: true, error: String(error) }); throw error; }
}

async function coordinate() {
  const toy = await mkdtemp(path.join(os.tmpdir(), "kor-pi-v3-toy-"));
  await writeFile(path.join(toy, "package.json"), JSON.stringify({ name: "kor-pi-v3-toy", version: "1.0.0", type: "module", scripts: { test: "node --test" } }, null, 2));
  await writeFile(path.join(toy, "cli.mjs"), "#!/usr/bin/env node\nconsole.log('usage: toy [--help]');\n");
  await writeFile(path.join(toy, "cli.test.mjs"), "import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import test from 'node:test';test('help',()=>assert.match(execFileSync(process.execPath,['cli.mjs'],{encoding:'utf8'}),/usage/));\n");
  await writeFile(path.join(toy, "README.md"), "# Toy CLI\n\nRun `node cli.mjs`.\n");
  execFileSync("git", ["init", "-b", "main"], { cwd: toy, stdio: "ignore" });
  execFileSync("git", ["add", "."], { cwd: toy }); execFileSync("git", ["-c", "user.name=kor-pi", "-c", "user.email=kor@example.invalid", "commit", "-m", "baseline"], { cwd: toy, stdio: "ignore" });
  const task = "Add a --version option to cli.mjs that prints exactly 1.0.0, add an automated test, and document the option in README.md.";
  const kernel = new FusionKernel({ startupProfile: "workhorse" }); const run = await kernel.createRun(toy, "live-coordinate", task);
  try {
    const scout = await kernel.fusePair(run, "scout", task, "scout");
    const plan = await kernel.fusePair(run, "planner", `${task}\nFUSED SCOUT:\n${scout.fused.text}`, "planner");
    const gate = await kernel.runGatedWrite(run, task, plan.fused.text);
    const [correctness, security] = await Promise.all([
      kernel.runReviewPair(run, "reviewer", `${task}\nThe immutable gate is green. Review the actual toy repository.`, "reviewer"),
      kernel.runReviewPair(run, "security-reviewer", `${task}\nReview the actual toy repository for security and trust issues.`, "security-reviewer"),
    ]);
    if (!reviewPassed(correctness.envelope) || !reviewPassed(security.envelope)) throw new Error(`live review failed: ${correctness.envelope.verdict}/${security.envelope.verdict}`);
    await kernel.runFusedDocumentation(run, task, `correctness=${correctness.envelope.verdict}; security=${security.envelope.verdict}`, { path: gate.path, digest: gate.digest });
    const tests = await runProcess("bun", ["run", "test"], { cwd: toy, timeoutMs: 120000 });
    await writeArtifact(run, "repository-validation.txt", `exit ${tests.code}\n${tests.stdout}${tests.stderr}`);
    if (tests.code !== 0) throw new Error("toy bun run test failed");
    await kernel.finalize(run, true, { live: true, toy, gateExitCode: gate.final.code, correctness: correctness.envelope.verdict, security: security.envelope.verdict, documentation: "completed" });
    console.log(`[LIVE PASS] coordinate — ${run.dir} — toy=${toy}`);
  } catch (error) { await kernel.finalize(run, false, { live: true, toy, error: error instanceof Error ? error.message : String(error) }); console.error(`[LIVE FAIL] coordinate — ${run.dir}`); throw error; }
}

if (mode === "parallel") await parallel();
else if (mode === "debate") await debate();
else if (mode === "coordinate") await coordinate();
else throw new Error("mode must be parallel, debate, or coordinate");
