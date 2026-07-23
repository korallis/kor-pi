import process from "node:process";
import { FusionKernel, reviewPassed } from "../extensions/kernel/index.ts";

const root = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
const mode = process.argv[2] ?? "matrix";
const task = "Inspect this kor-pi repository and verify that package.json exports one extension and config/defaults.json defines schema version 2 with exactly sota and workhorse. Be concise and cite observed files.";

async function fusionRun(label, options, kind = "fusion") {
  const kernel = new FusionKernel(options);
  const run = await kernel.createRun(root, label, task);
  try {
    let result;
    if (kind === "opinion") result = await kernel.opinion(run, task);
    else if (kind === "scout") result = await kernel.fusePair(run, "scout", task, "scout");
    else if (kind === "review") result = await kernel.runReviewPair(run, "reviewer", `${task}\nReturn a strict review of only these claims.`);
    else result = await kernel.fusePair(run, "planner", task, "fusion");
    const ok = kind !== "review" || reviewPassed(result.envelope);
    await kernel.finalize(run, ok, { live: true, label, kind });
    console.log(`[LIVE PASS] ${label} — ${run.dir}`);
    return run.dir;
  } catch (error) {
    await kernel.finalize(run, false, { live: true, label, kind, error: error instanceof Error ? error.message : String(error) });
    console.error(`[LIVE FAIL] ${label} — ${run.dir} — ${error instanceof Error ? error.message : String(error)}`);
    throw error;
  }
}

const jobs = mode === "quick" ? [
  ["sota-fusion", { startupProfile: "sota" }, "fusion"],
  ["workhorse-fusion", { startupProfile: "workhorse" }, "fusion"],
  ["grok-fusion", { startupProfile: "workhorse", architectModel: "xai/grok-4.5", architectThinking: "high" }, "fusion"],
] : mode === "roles" ? [
  ["sota-opinion", { startupProfile: "sota" }, "opinion"],
  ["sota-scout", { startupProfile: "sota" }, "scout"],
  ["sota-review", { startupProfile: "sota" }, "review"],
] : [
  ["sota-opinion", { startupProfile: "sota" }, "opinion"],
  ["sota-fusion", { startupProfile: "sota" }, "fusion"],
  ["workhorse-fusion", { startupProfile: "workhorse" }, "fusion"],
  ["grok-fusion", { startupProfile: "workhorse", architectModel: "xai/grok-4.5", architectThinking: "high" }, "fusion"],
  ["sota-scout", { startupProfile: "sota" }, "scout"],
  ["sota-review", { startupProfile: "sota" }, "review"],
];
for (const [label, options, kind] of jobs) await fusionRun(label, options, kind);
