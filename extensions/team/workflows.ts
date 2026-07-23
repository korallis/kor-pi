import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { type AgentConfig, type KorConfig, discoverAgents } from "./agents.ts";
import {
  READ_ONLY_TOOLS,
  agentRunError,
  agentRunSucceeded,
  createRunArtifacts,
  extractGateScript,
  gateHarnessError,
  mapWithConcurrencyLimit,
  parseJsonObject,
  parseReviewContract,
  reviewPassed,
  routeSnapshot,
  runRoutedAgent,
  runUvGate,
  sealArtifact,
  startWorkflowCancellation,
  type ReviewContract,
  type RoutedAgentResult,
  type WorkflowCancellation,
  writeArtifact,
  writeJsonArtifact,
} from "../shared/runtime.ts";

const DEFAULT_PARALLEL_AGENTS = ["scout", "planner", "reviewer", "security-reviewer"];
const DEFAULT_DEBATE_AGENTS = ["planner", "security-reviewer"];
const WRITE_TOOLS = new Set(["write", "edit"]);
const REVIEW_JSON_INSTRUCTION = `Return ONLY a JSON object with this exact contract:
{
  "verdict": "PASS" | "PASS WITH NOTES" | "FAIL",
  "findings": [{"severity":"BLOCKER"|"HIGH"|"MEDIUM"|"LOW","summary":"...","evidence":"path:line and observed fact","requiredFix":"..."}],
  "evidence": ["commands, paths, and results actually observed"],
  "requiredFixes": ["concrete required fix"],
  "residualRisk": "..."
}
Any BLOCKER/HIGH issue, broken acceptance criterion, or broken trust boundary requires FAIL. Do not modify files.`;

interface ParsedParallelInput { task: string; agents: string[]; }
interface ParsedDebateInput { topic: string; agents: string[]; rounds: number; }
interface ParsedCoordinateInput { task: string; corrections?: number; }

interface WorkflowEnvironment {
  agents: Map<string, AgentConfig>;
  config: KorConfig;
  configPaths: string[];
}

export interface WorkflowDependencies {
  runAgent: typeof runRoutedAgent;
  runGate: typeof runUvGate;
}

function shellWords(raw: string): string[] {
  const words: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;
  for (const char of raw.trim()) {
    if (escaped) { current += char; escaped = false; continue; }
    if (char === "\\" && quote !== "'") { escaped = true; continue; }
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      continue;
    }
    if (char === "'" || char === '"') { quote = char; continue; }
    if (/\s/.test(char)) {
      if (current) { words.push(current); current = ""; }
    } else current += char;
  }
  if (quote) throw new Error("unterminated quote");
  if (escaped) current += "\\";
  if (current) words.push(current);
  return words;
}

function consumeOption(tokens: string[], name: string): string | undefined {
  const exact = `--${name}`;
  const prefix = `${exact}=`;
  const inline = tokens.findIndex((token) => token.startsWith(prefix));
  if (inline >= 0) return tokens.splice(inline, 1)[0].slice(prefix.length);
  const at = tokens.indexOf(exact);
  if (at < 0) return undefined;
  if (!tokens[at + 1] || tokens[at + 1].startsWith("--")) throw new Error(`${exact} requires a value`);
  return tokens.splice(at, 2)[1];
}

function parsePositiveInteger(raw: string | undefined, name: string, min: number, max: number): number | undefined {
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${name} must be an integer from ${min} to ${max}`);
  return value;
}

export function parseParallelInput(raw: string): ParsedParallelInput {
  const tokens = shellWords(raw);
  const agentValue = consumeOption(tokens, "agents");
  const agents = agentValue ? agentValue.split(",").map((value) => value.trim()).filter(Boolean) : DEFAULT_PARALLEL_AGENTS;
  const task = tokens.join(" ").trim();
  if (!task) throw new Error("Usage: /parallel [--agents scout,planner] <task>");
  if (agents.length === 0 || new Set(agents).size !== agents.length) throw new Error("parallel agents must be unique and non-empty");
  return { task, agents };
}

export function parseDebateInput(raw: string): ParsedDebateInput {
  const tokens = shellWords(raw);
  const agentValue = consumeOption(tokens, "agents");
  const rounds = parsePositiveInteger(consumeOption(tokens, "rounds"), "rounds", 1, 5) ?? 2;
  const agents = agentValue ? agentValue.split(",").map((value) => value.trim()).filter(Boolean) : DEFAULT_DEBATE_AGENTS;
  const topic = tokens.join(" ").trim();
  if (!topic) throw new Error("Usage: /debate [--agents planner,security-reviewer] [--rounds 2] <topic>");
  if (agents.length < 2 || new Set(agents).size !== agents.length) throw new Error("debate requires at least two unique participants");
  return { topic, agents, rounds };
}

export function parseCoordinateInput(raw: string): ParsedCoordinateInput {
  const tokens = shellWords(raw);
  const corrections = parsePositiveInteger(consumeOption(tokens, "corrections"), "corrections", 0, 5);
  const task = tokens.join(" ").trim();
  if (!task) throw new Error("Usage: /coordinate [--corrections 2] <task>");
  return { task, corrections };
}

export function writeCapable(agent: AgentConfig): boolean {
  return Boolean(agent.tools?.some((tool) => WRITE_TOOLS.has(tool)));
}

export function assertNoOverlappingWriters(agents: AgentConfig[]): void {
  const writers = agents.filter(writeCapable);
  if (agents.length > 1 && writers.length > 0) {
    throw new Error(`parallel workflow rejected overlapping shared-cwd work with write-capable agent(s): ${writers.map((agent) => agent.name).join(", ")}`);
  }
}

function environment(cwd: string): WorkflowEnvironment {
  // Deterministic commands use package/global resources only. Project config and project
  // agents require the subagent tool's explicit trusted project scope and confirmation.
  const discovery = discoverAgents(cwd, "user", { allowProjectConfig: false });
  return { agents: new Map(discovery.agents.map((agent) => [agent.name, agent])), config: discovery.config, configPaths: discovery.configPaths };
}

function requireAgents(env: WorkflowEnvironment, names: string[]): AgentConfig[] {
  return names.map((name) => {
    const agent = env.agents.get(name);
    if (!agent) throw new Error(`unknown agent '${name}'`);
    return agent;
  });
}

function runFailure(result: RoutedAgentResult): Error {
  return new Error(`${result.agent} failed: ${agentRunError(result)}`);
}

function message(pi: ExtensionAPI, title: string, body: string, details: Record<string, unknown>): void {
  pi.sendMessage({ customType: "kor-workflow", content: `## ${title}\n\n${body}`, display: true, details });
}

function status(ctx: ExtensionCommandContext, text?: string): void {
  ctx.ui.setStatus("kor-workflow", text);
}

async function initializeArtifacts(
  task: string,
  env: WorkflowEnvironment,
  roles: string[],
  workflow: string,
): Promise<string> {
  const dir = await createRunArtifacts();
  await Promise.all([
    writeArtifact(dir, "request.md", `# ${workflow}\n\n${task}\n`),
    writeJsonArtifact(dir, "config.json", { workflow, configPaths: env.configPaths, resolvedAt: new Date().toISOString() }),
    writeJsonArtifact(dir, "routes.json", routeSnapshot(env.config, roles)),
  ]);
  return dir;
}

async function saveRun(dir: string, name: string, result: RoutedAgentResult): Promise<void> {
  await writeArtifact(dir, name, [
    `# ${result.agent}`,
    "",
    `- Model: ${result.model ?? "session default"}`,
    `- Thinking: ${result.thinking ?? "default"}`,
    `- Tools: ${result.tools.join(", ")}`,
    `- Exit: ${result.exitCode}`,
    `- Duration: ${result.durationMs}ms`,
    "",
    result.text || result.errorMessage || result.stderr || "(no output)",
    "",
  ].join("\n"));
}

function reviewFromRun(result: RoutedAgentResult): ReviewContract {
  if (!agentRunSucceeded(result)) {
    return { verdict: "FAIL", findings: [{ severity: "HIGH", summary: `${result.agent} execution failed`, evidence: agentRunError(result), requiredFix: "Restore a successful independent review run." }], evidence: [], requiredFixes: ["Rerun the failed reviewer."], residualRisk: "Review incomplete." };
  }
  try {
    return parseReviewContract(result.text);
  } catch (error) {
    return { verdict: "FAIL", findings: [{ severity: "HIGH", summary: `${result.agent} returned an invalid verdict contract`, evidence: error instanceof Error ? error.message : String(error), requiredFix: "Return the required validated JSON review contract." }], evidence: [], requiredFixes: ["Rerun the reviewer with valid structured output."], residualRisk: "Review output could not be validated." };
  }
}

async function runReviews(
  cwd: string,
  env: WorkflowEnvironment,
  task: string,
  plan: string,
  gateOutput: string,
  timeoutSeconds: number,
  runAgent: typeof runRoutedAgent,
  signal: AbortSignal,
): Promise<{ runs: RoutedAgentResult[]; correctness: ReviewContract; security: ReviewContract }> {
  const reviewers = requireAgents(env, ["reviewer", "security-reviewer"]);
  const prompts = [
    `Independently review the actual working tree for correctness against this task and fused plan.\n\nTASK:\n${task}\n\nPLAN:\n${plan}\n\nLATEST IMMUTABLE GATE OUTPUT:\n${gateOutput}\n\n${REVIEW_JSON_INSTRUCTION}`,
    `Independently security-review the actual working tree and trust boundaries against this task and fused plan.\n\nTASK:\n${task}\n\nPLAN:\n${plan}\n\nLATEST IMMUTABLE GATE OUTPUT:\n${gateOutput}\n\n${REVIEW_JSON_INSTRUCTION}`,
  ];
  const runs = await mapWithConcurrencyLimit(reviewers, 2, (agent, index) => runAgent({ cwd, agent, task: prompts[index], timeoutSeconds, signal }));
  return { runs, correctness: reviewFromRun(runs[0]), security: reviewFromRun(runs[1]) };
}

export default function registerWorkflowCommands(
  pi: ExtensionAPI,
  dependencies: WorkflowDependencies = { runAgent: runRoutedAgent, runGate: runUvGate },
): void {
  const activeRuns = new Set<WorkflowCancellation>();
  const beginRun = (ctx: ExtensionCommandContext, command: string): WorkflowCancellation => {
    const cancellation = startWorkflowCancellation(ctx, command);
    activeRuns.add(cancellation);
    return cancellation;
  };
  const endRun = (cancellation: WorkflowCancellation): void => {
    cancellation.release();
    activeRuns.delete(cancellation);
  };
  pi.on("session_shutdown", () => {
    for (const cancellation of activeRuns) cancellation.abort();
    activeRuns.clear();
  });
  pi.registerCommand("parallel", {
    description: "Run deterministic independent analysis on routed agents with artifacts and writer-overlap protection",
    handler: async (raw, ctx) => {
      let artifactsDir: string | undefined;
      const cancellation = beginRun(ctx, "parallel");
      try {
        const parsed = parseParallelInput(raw ?? "");
        const env = environment(ctx.cwd);
        const agents = requireAgents(env, parsed.agents);
        if (agents.length > env.config.maxParallel || agents.length > 8) throw new Error(`parallel task count exceeds configured concurrency limit ${env.config.maxParallel}`);
        assertNoOverlappingWriters(agents);
        artifactsDir = await initializeArtifacts(parsed.task, env, parsed.agents, "parallel");
        status(ctx, `parallel: 0/${agents.length}`);
        let completed = 0;
        const results = await mapWithConcurrencyLimit(agents, env.config.maxParallel, async (agent) => {
          // /parallel is analysis-only: even shell-capable reviewers receive a reduced
          // read-only set so concurrent tasks cannot mutate or race in the shared cwd.
          const result = await dependencies.runAgent({ cwd: ctx.cwd, agent, task: parsed.task, timeoutSeconds: env.config.timeoutSeconds, toolsOverride: READ_ONLY_TOOLS, signal: cancellation.signal });
          await saveRun(artifactsDir as string, `${agent.name}.md`, result);
          completed += 1;
          status(ctx, `parallel: ${completed}/${agents.length}`);
          return result;
        });
        const ok = results.every(agentRunSucceeded);
        await writeJsonArtifact(artifactsDir, "summary.json", { workflow: "parallel", ok, agents: results.map((result) => ({ agent: result.agent, model: result.model, exitCode: result.exitCode })) });
        message(pi, ok ? "Parallel PASS" : "Parallel FAIL", results.map((result) => `### ${result.agent}\n${result.text || agentRunError(result)}`).join("\n\n"), { workflow: "parallel", ok, artifactsDir });
      } catch (error) {
        if (artifactsDir) await writeJsonArtifact(artifactsDir, "summary.json", { workflow: "parallel", ok: false, error: error instanceof Error ? error.message : String(error) });
        ctx.ui.notify(`kor-pi /parallel: ${error instanceof Error ? error.message : String(error)}${artifactsDir ? `\nArtifacts: ${artifactsDir}` : ""}`, "error");
      } finally { status(ctx); endRun(cancellation); }
    },
  });

  pi.registerCommand("debate", {
    description: "Run deterministic rebuttal rounds followed by a fresh read-only judge and artifact-backed verdict",
    handler: async (raw, ctx) => {
      let artifactsDir: string | undefined;
      const cancellation = beginRun(ctx, "debate");
      try {
        const parsed = parseDebateInput(raw ?? "");
        const env = environment(ctx.cwd);
        const participants = requireAgents(env, parsed.agents);
        if (participants.some(writeCapable)) throw new Error("debate participants must be read-only");
        artifactsDir = await initializeArtifacts(parsed.topic, env, [...parsed.agents, "planner"], "debate");
        const roundArtifacts: string[] = [];
        const allRuns: RoutedAgentResult[] = [];
        for (let round = 1; round <= parsed.rounds; round++) {
          status(ctx, `debate: round ${round}/${parsed.rounds}`);
          const prior = roundArtifacts.length > 0 ? `\n\nRead every prior-round artifact in full before rebutting:\n${roundArtifacts.join("\n")}` : "";
          const roundPrompt = (agent: AgentConfig) => `Debate topic: ${parsed.topic}${prior}\n\nAs ${agent.name}, give the strongest evidence-based position, rebut prior positions when present, state assumptions/risks, identify what evidence would change your view, and provide a final recommendation.`;
          const runs = await mapWithConcurrencyLimit(participants, env.config.maxParallel, (agent) => dependencies.runAgent({ cwd: ctx.cwd, agent, task: roundPrompt(agent), timeoutSeconds: env.config.timeoutSeconds, toolsOverride: READ_ONLY_TOOLS, signal: cancellation.signal }));
          if (runs.some((run) => !agentRunSucceeded(run))) throw runFailure(runs.find((run) => !agentRunSucceeded(run)) as RoutedAgentResult);
          allRuns.push(...runs);
          const roundText = runs.map((run) => `## ${run.agent}\n\n${run.text}`).join("\n\n");
          roundArtifacts.push(await writeArtifact(artifactsDir, `debate-round-${round}.md`, roundText));
        }

        status(ctx, "debate: fresh judge");
        const judge = requireAgents(env, ["planner"])[0];
        const judgeRun = await dependencies.runAgent({
          cwd: ctx.cwd,
          agent: judge,
          toolsOverride: READ_ONLY_TOOLS,
          timeoutSeconds: env.config.timeoutSeconds,
          signal: cancellation.signal,
          task: `You are a fresh read-only judge. Read every complete round artifact below. Do not vote by majority. Weigh repository evidence, severity, reversibility, and uncertainty.\n\nTOPIC:\n${parsed.topic}\n\nROUND ARTIFACTS:\n${roundArtifacts.join("\n")}\n\nReturn ONLY JSON: {"verdict":"chosen option or decision","supportingEvidence":["..."],"rejectedAlternatives":["..."],"dissent":"steel-manned dissent","risks":["..."],"nextStep":"reversible next step"}`,
        });
        if (!agentRunSucceeded(judgeRun)) throw runFailure(judgeRun);
        const verdict = parseJsonObject(judgeRun.text);
        await Promise.all([
          writeJsonArtifact(artifactsDir, "judge.json", verdict),
          writeJsonArtifact(artifactsDir, "summary.json", { workflow: "debate", ok: true, participants: parsed.agents, rounds: parsed.rounds, verdict }),
        ]);
        message(pi, "Debate verdict", `\`\`\`json\n${JSON.stringify(verdict, null, 2)}\n\`\`\``, { workflow: "debate", ok: true, artifactsDir, participants: parsed.agents, rounds: parsed.rounds, runCount: allRuns.length + 1 });
      } catch (error) {
        if (artifactsDir) await writeJsonArtifact(artifactsDir, "summary.json", { workflow: "debate", ok: false, error: error instanceof Error ? error.message : String(error) });
        ctx.ui.notify(`kor-pi /debate: ${error instanceof Error ? error.message : String(error)}${artifactsDir ? `\nArtifacts: ${artifactsDir}` : ""}`, "error");
      } finally { status(ctx); endRun(cancellation); }
    },
  });

  pi.registerCommand("coordinate", {
    description: "Run the deterministic scout → fused plan → immutable gate → build → reviews → bounded correction → documentation state machine",
    handler: async (raw, ctx) => {
      let artifactsDir: string | undefined;
      const cancellation = beginRun(ctx, "coordinate");
      const summary: Record<string, unknown> = { workflow: "coordinate", ok: false, state: "initializing" };
      const finishFailure = async (error: unknown) => {
        const text = error instanceof Error ? error.message : String(error);
        summary.ok = false; summary.error = text;
        if (artifactsDir) await writeJsonArtifact(artifactsDir, "summary.json", summary);
        ctx.ui.notify(`kor-pi /coordinate: ${text}${artifactsDir ? `\nArtifacts: ${artifactsDir}` : ""}`, "error");
      };

      try {
        const parsed = parseCoordinateInput(raw ?? "");
        const env = environment(ctx.cwd);
        const maxCorrections = parsed.corrections ?? env.config.maxCorrections;
        const required = requireAgents(env, ["scout", "planner", "builder", "reviewer", "security-reviewer", "documenter"]);
        artifactsDir = await initializeArtifacts(parsed.task, env, required.map((agent) => agent.name), "coordinate");
        Object.assign(summary, { artifactsDir, maxCorrections, states: [] as string[] });
        const states = summary.states as string[];

        status(ctx, "coordinate: scout reconnaissance");
        states.push("scout"); summary.state = "scout";
        const scout = env.agents.get("scout") as AgentConfig;
        const scoutRun = await dependencies.runAgent({ cwd: ctx.cwd, agent: scout, task: `Reconnoitre this request before any edits. Identify repository guidance, relevant files, behavior, tests, constraints, and evidence.\n\n${parsed.task}`, timeoutSeconds: env.config.timeoutSeconds, toolsOverride: READ_ONLY_TOOLS, signal: cancellation.signal });
        await saveRun(artifactsDir, "scout.md", scoutRun);
        if (!agentRunSucceeded(scoutRun)) throw runFailure(scoutRun);

        status(ctx, "coordinate: independent read-only plans");
        states.push("planning"); summary.state = "planning";
        const planner = env.agents.get("planner") as AgentConfig;
        const builder = env.agents.get("builder") as AgentConfig;
        const planningTask = `Produce an implementation-ready plan only; do not edit. Include immutable acceptance criteria and exact validation.\n\nREQUEST:\n${parsed.task}\n\nSCOUT EVIDENCE:\n${scoutRun.text}`;
        const [planA, planB] = await Promise.all([
          dependencies.runAgent({ cwd: ctx.cwd, agent: planner, task: planningTask, timeoutSeconds: env.config.timeoutSeconds, toolsOverride: READ_ONLY_TOOLS, signal: cancellation.signal }),
          dependencies.runAgent({ cwd: ctx.cwd, agent: builder, task: planningTask, timeoutSeconds: env.config.timeoutSeconds, toolsOverride: READ_ONLY_TOOLS, signal: cancellation.signal }),
        ]);
        await Promise.all([saveRun(artifactsDir, "planner-a.md", planA), saveRun(artifactsDir, "planner-b.md", planB)]);
        if (!agentRunSucceeded(planA)) throw runFailure(planA);
        if (!agentRunSucceeded(planB)) throw runFailure(planB);

        status(ctx, "coordinate: fuse plan");
        const fuser = await dependencies.runAgent({
          cwd: ctx.cwd,
          agent: planner,
          timeoutSeconds: env.config.timeoutSeconds,
          toolsOverride: READ_ONLY_TOOLS,
          signal: cancellation.signal,
          task: `Critically fuse these independent plans. Resolve conflicts against repository evidence. Return one implementation-ready plan with exact acceptance criteria; no edits.\n\nREQUEST:\n${parsed.task}\n\nPLAN A (${planA.model}):\n${planA.text}\n\nPLAN B (${planB.model}):\n${planB.text}`,
        });
        if (!agentRunSucceeded(fuser)) throw runFailure(fuser);
        await writeArtifact(artifactsDir, "plan-fused.md", fuser.text);

        status(ctx, "coordinate: validator designs immutable gate");
        states.push("gate-design"); summary.state = "gate-design";
        const validator = await dependencies.runAgent({
          cwd: ctx.cwd,
          agent: planner,
          timeoutSeconds: env.config.timeoutSeconds,
          toolsOverride: READ_ONLY_TOOLS,
          signal: cancellation.signal,
          task: `Design a deterministic uv single-file Python acceptance gate BEFORE any builder edits. The gate runs with cwd ${ctx.cwd}; it must be non-destructive, local-only, fail on the current baseline, and fully prove the request and fused acceptance criteria. Do not modify files. Return ONLY valid JSON with keys "gate" (the complete Python source string) and "acceptanceCriteria" (array of strings).\n\nREQUEST:\n${parsed.task}\n\nFUSED PLAN:\n${fuser.text}`,
        });
        if (!agentRunSucceeded(validator)) throw runFailure(validator);
        const gateScript = extractGateScript(validator.text);
        const gatePath = await writeArtifact(artifactsDir, "gate.py", gateScript);
        const gateDigest = await sealArtifact(gatePath);
        summary.gateSha256 = gateDigest;
        let acceptanceCriteria: unknown = [];
        try { acceptanceCriteria = parseJsonObject(validator.text).acceptanceCriteria ?? []; } catch { /* gate fallback */ }
        const baseline = await dependencies.runGate(gatePath, ctx.cwd, cancellation.signal, gateDigest);
        await writeArtifact(artifactsDir, "gate-baseline.txt", `exit ${baseline.code}\n\n${baseline.stdout}${baseline.stderr}`);
        const baselineHarnessError = gateHarnessError(baseline);
        if (baselineHarnessError) throw new Error(baselineHarnessError);
        if (baseline.code === 0) throw new Error("immutable acceptance gate passed before implementation; validator failed to establish a RED baseline");

        states.push("build"); summary.state = "build";
        let correction = 0;
        let buildRound = 1;
        let builderPrompt = `Implement the request completely in the working tree. Follow repository guidance. The acceptance gate at ${gatePath} is immutable and outside the repository: never edit it. Run the repository's own checks.\n\nREQUEST:\n${parsed.task}\n\nFUSED PLAN:\n${fuser.text}\n\nACCEPTANCE CRITERIA:\n${JSON.stringify(acceptanceCriteria, null, 2)}`;
        let finalGateOutput = "";
        let correctness: ReviewContract | undefined;
        let security: ReviewContract | undefined;

        while (true) {
          status(ctx, `coordinate: builder round ${buildRound}`);
          const buildRun = await dependencies.runAgent({ cwd: ctx.cwd, agent: builder, task: builderPrompt, timeoutSeconds: env.config.timeoutSeconds, signal: cancellation.signal });
          await saveRun(artifactsDir, `builder-round-${buildRound}.md`, buildRun);
          if (!agentRunSucceeded(buildRun)) throw runFailure(buildRun);

          status(ctx, `coordinate: immutable gate round ${buildRound}`);
          const gate = await dependencies.runGate(gatePath, ctx.cwd, cancellation.signal, gateDigest);
          finalGateOutput = `exit ${gate.code}\n\n${gate.stdout}${gate.stderr}`;
          await writeArtifact(artifactsDir, `gate-round-${buildRound}.txt`, finalGateOutput);
          const harnessError = gateHarnessError(gate);
          if (harnessError) throw new Error(harnessError);
          if (gate.code !== 0) {
            if (correction >= maxCorrections) throw new Error(`immutable gate still fails after ${correction} correction(s); correction cap exhausted`);
            correction += 1; buildRound += 1;
            states.push(`correction-${correction}`); summary.state = `correction-${correction}`;
            builderPrompt = `Correct the implementation using this immutable gate failure. Do not edit ${gatePath}. Keep valid prior work and run tests.\n\nREQUEST:\n${parsed.task}\n\nFUSED PLAN:\n${fuser.text}\n\nGATE FAILURE:\n${finalGateOutput}`;
            continue;
          }

          status(ctx, "coordinate: independent correctness + security reviews");
          states.push("reviews"); summary.state = "reviews";
          const reviews = await runReviews(ctx.cwd, env, parsed.task, fuser.text, finalGateOutput, env.config.timeoutSeconds, dependencies.runAgent, cancellation.signal);
          correctness = reviews.correctness;
          security = reviews.security;
          await Promise.all([
            writeJsonArtifact(artifactsDir, "review.json", correctness),
            writeJsonArtifact(artifactsDir, "security-review.json", security),
            writeJsonArtifact(artifactsDir, `review-round-${buildRound}.json`, correctness),
            writeJsonArtifact(artifactsDir, `security-review-round-${buildRound}.json`, security),
          ]);
          if (reviewPassed(correctness) && reviewPassed(security)) break;
          if (correction >= maxCorrections) throw new Error(`review failure remains after ${correction} correction(s); correction cap exhausted`);
          correction += 1; buildRound += 1;
          states.push(`correction-${correction}`); summary.state = `correction-${correction}`;
          builderPrompt = `Correct the implementation for the independent structured findings below. Do not edit the immutable gate ${gatePath}. After fixing, rerun project validation.\n\nREQUEST:\n${parsed.task}\n\nCORRECTNESS REVIEW:\n${JSON.stringify(correctness, null, 2)}\n\nSECURITY REVIEW:\n${JSON.stringify(security, null, 2)}`;
        }

        // PASS and PASS WITH NOTES are both accepted completion verdicts; FAIL never reaches documentation.
        status(ctx, "coordinate: document verified final state");
        states.push("documenter"); summary.state = "documenter";
        const documenter = env.agents.get("documenter") as AgentConfig;
        const documentation = await dependencies.runAgent({
          cwd: ctx.cwd,
          agent: documenter,
          timeoutSeconds: env.config.timeoutSeconds,
          signal: cancellation.signal,
          task: `Document only the verified final state for this completed request. Update canonical docs/examples where needed; do not alter production behavior.\n\nREQUEST:\n${parsed.task}\n\nFUSED PLAN:\n${fuser.text}\n\nGATE:\n${finalGateOutput}\n\nCORRECTNESS:\n${JSON.stringify(correctness, null, 2)}\n\nSECURITY:\n${JSON.stringify(security, null, 2)}`,
        });
        await saveRun(artifactsDir, "documentation.md", documentation);
        if (!agentRunSucceeded(documentation)) throw runFailure(documentation);

        const finalGate = await dependencies.runGate(gatePath, ctx.cwd, cancellation.signal, gateDigest);
        await writeArtifact(artifactsDir, "gate-final.txt", `exit ${finalGate.code}\n\n${finalGate.stdout}${finalGate.stderr}`);
        const finalHarnessError = gateHarnessError(finalGate);
        if (finalHarnessError) throw new Error(finalHarnessError);
        if (finalGate.code !== 0) throw new Error("documentation changed the working tree such that the immutable gate no longer passes");

        Object.assign(summary, {
          ok: true,
          state: "complete",
          gateExitCode: finalGate.code,
          corrections: correction,
          correctnessVerdict: correctness?.verdict,
          securityVerdict: security?.verdict,
          documentation: "completed",
          completionRule: "gate=0 and reviews are PASS or PASS WITH NOTES and documentation succeeded",
        });
        states.push("complete");
        await writeJsonArtifact(artifactsDir, "summary.json", summary);
        message(pi, "Coordinate PASS", [
          `Artifacts: \`${artifactsDir}\``,
          `Gate: PASS (exit 0)`,
          `Correctness: ${correctness?.verdict}`,
          `Security: ${security?.verdict}`,
          `Corrections: ${correction}/${maxCorrections}`,
          `Documentation: completed`,
        ].join("\n\n"), { ...summary, artifactsDir });
      } catch (error) {
        await finishFailure(error);
      } finally { status(ctx); endRun(cancellation); }
    },
  });
}
