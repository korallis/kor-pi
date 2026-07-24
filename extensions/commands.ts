import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import {
  PROFILE_NAMES,
  ROLE_NAMES,
  type ProfileName,
  type ResolveOptions,
  type RoleName,
  type ThinkingLevel,
  DEFAULT_CONFIG_PATH,
  discoverAgents,
  loadKorConfig,
  loadWorkerBrief,
  migrateV1,
  resolveRunProfile,
  validateConfig,
  validateEffectiveConfig,
} from "./config.ts";
import {
  FusionKernel,
  PASSING_VERDICTS,
  mapWithConcurrencyLimit,
  providerExtensionPath,
  reviewPassed,
  runUvGate,
  sha256,
  writeArtifact,
  writeJson,
  type ReviewEnvelope,
  type ReviewResult,
  type RunContext,
} from "./kernel/index.ts";
import { buildMissionReport, listArtifactNames } from "./kernel/report.ts";

interface SessionState {
  profile?: ProfileName;
  architectThinking?: ThinkingLevel;
  builderThinking?: ThinkingLevel;
  activeRuns: Set<AbortController>;
}
interface StartupOptions extends ResolveOptions {}

const READ_ONLY_ROLES = new Set<RoleName>(["scout", "planner", "reviewer", "security-reviewer"]);
const DEFAULT_PARALLEL: RoleName[] = ["scout", "planner", "reviewer", "security-reviewer"];
const STATUS_STOPPED = "⊘ STOPPED — Escape pressed";

function words(raw: string): string[] {
  const output: string[] = []; let current = ""; let quote: string | undefined; let escaped = false;
  for (const char of raw.trim()) {
    if (escaped) { current += char; escaped = false; continue; }
    if (char === "\\" && quote !== "'") { escaped = true; continue; }
    if (quote) { if (char === quote) quote = undefined; else current += char; continue; }
    if (char === "'" || char === '"') { quote = char; continue; }
    if (/\s/.test(char)) { if (current) output.push(current); current = ""; } else current += char;
  }
  if (quote) throw new Error("unterminated quote"); if (current) output.push(current); return output;
}
function option(tokens: string[], name: string): string | undefined {
  const inline = tokens.findIndex((token) => token.startsWith(`--${name}=`));
  if (inline >= 0) return tokens.splice(inline, 1)[0].slice(name.length + 3);
  const index = tokens.indexOf(`--${name}`); if (index < 0) return undefined;
  if (!tokens[index + 1]) throw new Error(`--${name} needs a value`);
  return tokens.splice(index, 2)[1];
}
function parseRoles(value: string | undefined, defaults: RoleName[]): RoleName[] {
  const values = value ? value.split(",").map((item) => item.trim()).filter(Boolean) : defaults;
  if (!values.length || new Set(values).size !== values.length || values.some((name) => !(ROLE_NAMES as readonly string[]).includes(name))) throw new Error(`roles must be unique members of ${ROLE_NAMES.join(", ")}`);
  return values as RoleName[];
}
function positive(value: string | undefined, label: string, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  const number = Number(value); if (!Number.isInteger(number) || number < min || number > max) throw new Error(`${label} must be ${min}-${max}`); return number;
}
function notifyResult(pi: ExtensionAPI, title: string, run: RunContext, body: string, ok = true, extra: Record<string, unknown> = {}): void {
  pi.sendMessage({ customType: "kor-pi", content: `## ${title}\n\n${body}\n\nArtifacts: \`${run.dir}\``, display: true, details: { ok, partial: !ok, workflow: run.workflow, runId: run.id, artifactsDir: run.dir, profile: run.profile.name, ...extra } });
}
function errorText(error: unknown): string { return error instanceof Error ? error.message : String(error); }

async function writeWorkspacePlan(run: RunContext, planText: string): Promise<string> {
  const relativeDir = run.profile.config.planOutputDir?.trim() || ".kor";
  const dir = path.resolve(run.cwd, relativeDir);
  await fs.promises.mkdir(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `plan-${run.id}.md`);
  await fs.promises.writeFile(file, `${planText.trim()}\n`, { mode: 0o600 });
  await writeArtifact(run, "planner/workspace-plan-path.txt", `${path.relative(run.cwd, file)}\n`);
  return file;
}

function extractAcceptanceCriteria(planText: string): string {
  const match = planText.match(/(?:acceptance criteria|validation matrix|definition of done)[\s\S]*?(?=\n## |\n# |\s*$)/i);
  return (match?.[0] ?? planText).slice(0, 8_000);
}

async function ensureGitignoreKor(cwd: string): Promise<void> {
  const gitignore = path.join(cwd, ".gitignore");
  const marker = ".kor/";
  try {
    const existing = fs.existsSync(gitignore) ? await fs.promises.readFile(gitignore, "utf8") : "";
    if (existing.split(/\r?\n/).some((line) => line.trim() === marker)) return;
    await fs.promises.appendFile(gitignore, `${existing.endsWith("\n") || !existing ? "" : "\n"}${marker}\n`);
  } catch { /* best-effort */ }
}

export function coordinateCompletionSatisfied(gateOk: boolean, correctness: ReviewEnvelope, security: ReviewEnvelope, documentationCompleted: boolean): boolean {
  return gateOk && reviewPassed(correctness) && reviewPassed(security) && documentationCompleted;
}

export function registerKorCommands(pi: ExtensionAPI, startup: StartupOptions = {}): void {
  const state: SessionState = { activeRuns: new Set() };
  const options = (): ResolveOptions => ({ ...startup, sessionProfile: state.profile, architectThinking: state.architectThinking ?? startup.architectThinking, builderThinking: state.builderThinking ?? startup.builderThinking });
  const kernel = () => new FusionKernel(options());
  const begin = (ctx: ExtensionCommandContext, command: string): { controller: AbortController; release: () => void } => {
    const controller = new AbortController(); state.activeRuns.add(controller);
    let unsubscribe = () => {};
    if (ctx.mode === "tui") {
      unsubscribe = ctx.ui.onTerminalInput?.((data: string) => {
        if (data === "\u001b") { controller.abort(); ctx.ui.setStatus("kor-pi", `${command}: cancelling descendants…`); return { consume: true }; }
        return undefined;
      }) ?? (() => {});
    }
    return { controller, release: () => { unsubscribe(); state.activeRuns.delete(controller); ctx.ui.setStatus("kor-pi", undefined); } };
  };
  const command = (name: string, description: string, handler: (raw: string, ctx: ExtensionCommandContext, fusion: FusionKernel, signal: AbortSignal) => Promise<void>) => ({
    description,
    handler: async (raw: string | undefined, ctx: ExtensionCommandContext) => {
      const active = begin(ctx, name); const fusion = kernel();
      try { ctx.ui.setStatus("kor-pi", `${name}: resolving frozen profile`); await handler(raw ?? "", ctx, fusion, active.controller.signal); }
      catch (error) {
        if (active.controller.signal.aborted) {
          const artifactsDir = fusion.lastRun?.dir;
          pi.sendMessage({ customType: "kor-pi", content: `${STATUS_STOPPED}\n\nThe complete descendant tree was cancelled.${artifactsDir ? `\n\nArtifacts: \`${artifactsDir}\`` : ""}`, display: true, details: { ok: false, partial: true, stopped: true, workflow: name, runId: fusion.lastRun?.id, artifactsDir, profile: fusion.lastRun?.profile.name } });
        }
        ctx.ui.notify(`kor-pi /${name}: ${errorText(error)}`, "error");
      }
      finally { active.release(); }
    },
  });

  pi.on("session_shutdown", () => { for (const controller of state.activeRuns) controller.abort(); state.activeRuns.clear(); });

  pi.registerCommand("kor", {
    description: "Show the fusion-native kor-pi command surface",
    handler: async (_raw, ctx) => ctx.ui.notify([
      "kor-pi 3: two compute lanes, six role contracts, one fusion kernel",
      "Profiles: /kor-profile /kor-routes /kor-config /kor-doctor · UI: /kor-ui full|compact|off",
      "Focused: /scout /plan /build /review /security /document",
      "Team: /parallel /debate /coordinate /team",
      "Harness: /opinion /fusion /auto-validate /thinking /system-prompt /fh-reset /kor-replay",
      "Plan checkpoint: /coordinate --plan-only | --from-plan <file>",
      "Raw host chat is not fused; kor commands are.",
    ].join("\n"), "info"),
  });

  pi.registerCommand("kor-profile", {
    description: "Inspect or switch the session-wide sota/workhorse fusion profile",
    handler: async (raw, ctx) => {
      const requested = raw.trim();
      if (requested) {
        if (!(PROFILE_NAMES as readonly string[]).includes(requested)) { ctx.ui.notify(`Unknown profile '${requested}'. Valid profiles: ${PROFILE_NAMES.join(", ")}`, "error"); return; }
        if (state.activeRuns.size) { ctx.ui.notify("Cannot switch profile while a kor run is active", "error"); return; }
        state.profile = requested as ProfileName;
      }
      const resolved = resolveRunProfile(ctx.cwd, options());
      ctx.ui.notify([
        `profile=${resolved.name} source=${resolved.selectionSource}`,
        `ARCHITECT ${resolved.architect.model} family=${resolved.architect.family} thinking=${resolved.architect.thinking}`,
        `BUILDER   ${resolved.builder.model} family=${resolved.builder.family} thinking=${resolved.builder.thinking}`,
        ...resolved.warnings.map((warning) => `WARNING ${warning}`),
      ].join("\n"), resolved.warnings.length ? "warning" : "info");
    },
  });

  pi.registerCommand("kor-routes", {
    description: "Show the frozen profile pair and role topologies",
    handler: async (_raw, ctx) => {
      const resolved = resolveRunProfile(ctx.cwd, options());
      const agents = discoverAgents(ctx.cwd).agents;
      ctx.ui.notify([
        `kor-pi ${resolved.name} (${resolved.selectionSource})`,
        `ARCHITECT ${resolved.architect.model}:${resolved.architect.thinking} [${resolved.architect.family}]`,
        `BUILDER   ${resolved.builder.model}:${resolved.builder.thinking} [${resolved.builder.family}]`,
        "",
        ...agents.map((agent) => `${agent.name.padEnd(18)} ${agent.topology.padEnd(22)} ceiling=${agent.tools.join(",")}`),
        "",
        `Loaded: ${resolved.configPaths.join(" -> ")}`,
      ].join("\n"), "info");
    },
  });

  pi.registerCommand("kor-doctor", {
    description: "Validate fusion profiles, model discovery, trust, capabilities, and thinking ceilings",
    handler: async (_raw, ctx) => {
      const lines: string[] = [];
      try {
        const loaded = loadKorConfig(ctx.cwd);
        const resolved = resolveRunProfile(ctx.cwd, options());
        validateEffectiveConfig(loaded.config, "doctor", "user");
        lines.push("PASS schema version 2 and capability ceilings");
        lines.push(`${!loaded.projectConfigLoaded ? "PASS" : "FAIL"} trust boundary: project config ignored by default`);
        for (const profileName of PROFILE_NAMES) {
          const profile = loaded.config.profiles[profileName];
          for (const lane of ["architect", "builder"] as const) {
            const route = profile[lane]; const [provider, id] = route.model.split("/", 2);
            const providerPath = providerExtensionPath(provider);
            const available = Boolean(ctx.modelRegistry.find(provider, id)) || Boolean(providerPath && fs.existsSync(providerPath));
            const severity = profileName === resolved.name ? (available ? "PASS" : "FAIL") : (available ? "PASS" : "WARN");
            lines.push(`${severity} ${profileName}/${lane}: ${route.model}:${route.thinking}`);
          }
        }
        lines.push(`PASS active profile=${resolved.name} cross-family=${resolved.architect.family}/${resolved.builder.family}`);
        for (const warning of resolved.warnings) lines.push(`WARN ${warning}`);
      } catch (error) { lines.push(`FAIL ${errorText(error)}`); }
      ctx.ui.notify(lines.join("\n"), lines.some((line) => line.startsWith("FAIL")) ? "error" : lines.some((line) => line.startsWith("WARN")) ? "warning" : "info");
    },
  });

  pi.registerCommand("kor-config", {
    description: "Edit global version-2 configuration or explicitly migrate version 1",
    handler: async (raw, ctx) => {
      if (ctx.mode !== "tui") { ctx.ui.notify("/kor-config requires TUI mode", "error"); return; }
      const file = path.join(getAgentDir(), "kor-pi.json");
      let value: unknown = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : JSON.parse(fs.readFileSync(DEFAULT_CONFIG_PATH, "utf8"));
      if (raw.trim() === "--migrate") {
        const migrated = migrateV1(value); value = migrated.config;
        const approved = await ctx.ui.confirm("Migrate kor-pi config?", `Discarded role model routes: ${migrated.discarded.join(", ") || "none"}\nA mode-0600 backup will be created.`);
        if (!approved) return;
        if (fs.existsSync(file)) {
          const backup = `${file}.v1-${Date.now()}.bak`;
          fs.copyFileSync(file, backup); fs.chmodSync(backup, 0o600);
        }
      }
      const edited = await ctx.ui.editor(`Edit ${file}`, `${JSON.stringify(value, null, 2)}\n`); if (edited === undefined) return;
      const parsed = JSON.parse(edited) as unknown;
      validateConfig(parsed, file, { partial: true });
      const temp = `${file}.${process.pid}.tmp`; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(temp, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 }); fs.renameSync(temp, file); fs.chmodSync(file, 0o600);
      loadKorConfig(ctx.cwd); ctx.ui.notify(`Saved validated version-2 config: ${file}`, "info");
    },
  });

  pi.registerCommand("thinking", {
    description: "Inspect or tune both fusion-lane thinking levels for future runs",
    handler: async (raw, ctx) => {
      const tokens = words(raw); const allowed = new Set(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
      if (tokens.length) {
        if (tokens.length === 1 && allowed.has(tokens[0])) { state.architectThinking = tokens[0] as ThinkingLevel; state.builderThinking = tokens[0] as ThinkingLevel; }
        else if (tokens.length === 2 && ["architect", "builder"].includes(tokens[0]) && allowed.has(tokens[1])) state[`${tokens[0]}Thinking` as "architectThinking" | "builderThinking"] = tokens[1] as ThinkingLevel;
        else { ctx.ui.notify("Usage: /thinking [level] or /thinking architect|builder level", "error"); return; }
      }
      const route = resolveRunProfile(ctx.cwd, options()); ctx.ui.notify(`ARCHITECT=${route.architect.thinking} BUILDER=${route.builder.thinking}`, "info");
    },
  });

  pi.registerCommand("system-prompt", {
    description: "Show fusion role contracts and topology prompts",
    handler: async (_raw, ctx) => {
      const agents = discoverAgents(ctx.cwd).agents;
      pi.sendMessage({ customType: "kor-pi", content: agents.map((agent) => `## ${agent.name} — ${agent.topology}\n\n${agent.systemPrompt}`).join("\n\n"), display: true });
    },
  });

  pi.registerCommand("fh-reset", {
    description: "Reset persistent standalone model-keyed fusion session metadata",
    handler: async (_raw, ctx) => {
      const root = path.join(getAgentDir(), "kor-pi-sessions", path.basename(ctx.cwd));
      await fs.promises.rm(root, { recursive: true, force: true }); ctx.ui.notify(`Reset fusion session metadata: ${root}`, "info");
    },
  });

  pi.registerCommand("opinion", command("opinion", "Run both independent profile lanes without a reducer", async (raw, ctx, fusion, signal) => {
    if (!raw.trim()) throw new Error("Usage: /opinion <task>"); const run = await fusion.createRun(ctx.cwd, "opinion", raw, signal);
    try { const pair = await fusion.opinion(run, raw); await fusion.finalize(run, true, { reducerCalls: 0 }); notifyResult(pi, "Opinion (two independent lanes)", run, `### ARCHITECT\n${pair.architect.text}\n\n### BUILDER\n${pair.builder.text}`); }
    catch (error) { await fusion.finalize(run, false, { partial: true, error: errorText(error) }); throw error; }
  }));
  pi.registerCommand("fusion", command("fusion", "Run two independent lanes and one fresh attributed reducer with a neutral worker brief", async (raw, ctx, fusion, signal) => {
    if (!raw.trim()) throw new Error("Usage: /fusion <task>"); const run = await fusion.createRun(ctx.cwd, "fusion", raw, signal);
    try {
      const workerBrief = loadWorkerBrief();
      const result = await fusion.fusePair(run, "scout", `${raw}\n\nNeutral worker contract:\n${workerBrief}`, "fusion");
      await fusion.finalize(run, true, { fusedMarkdown: result.fused.text, workerBrief: true });
      notifyResult(pi, "Fusion", run, result.fused.text);
    }
    catch (error) { await fusion.finalize(run, false, { error: errorText(error) }); throw error; }
  }));
  pi.registerCommand("auto-validate", command("auto-validate", "Fuse a plan, design immutable RED gate, execute one gated writer, and verify claims", async (raw, ctx, fusion, signal) => {
    if (!raw.trim()) throw new Error("Usage: /auto-validate <task>"); const run = await fusion.createRun(ctx.cwd, "auto-validate", raw, signal);
    try {
      const plan = await fusion.fusePair(run, "planner", `Plan this implementation and define executable acceptance criteria.\n\n${raw}`, "planner");
      const gate = await fusion.runGatedWrite(run, raw, plan.fused.text);
      if (gate.ok) {
        const verified = await fusion.verifyClaims(run, gate.writer);
        if (verified.refuted.length) throw new Error(`claim verification REFUTED: ${verified.refuted.map((item) => item.claim).join("; ")}`);
      }
      await fusion.collectChangeSet(run);
      await fusion.finalize(run, gate.ok, { gateSha256: gate.digest, corrections: gate.corrections });
      notifyResult(pi, gate.ok ? "Auto-validate PASS" : "Auto-validate FAIL", run, `Gate: ${gate.ok ? "PASS" : "FAIL"}\nCorrections: ${gate.corrections}`, gate.ok, { gateDigest: gate.digest, gateBaseline: "RED", gateFinal: gate.ok ? "GREEN" : "RED" });
    } catch (error) { await fusion.finalize(run, false, { error: errorText(error) }); throw error; }
  }));

  const focused = (commandName: string, role: RoleName) => command(commandName, `Execute fusion-native ${role} topology`, async (raw, ctx, fusion, signal) => {
    if (!raw.trim()) throw new Error(`Usage: /${commandName} <task>`); const run = await fusion.createRun(ctx.cwd, commandName, raw, signal);
    try {
      if (role === "builder") {
        const plan = await fusion.fusePair(run, "planner", `Plan implementation: ${raw}`, "planner"); const gate = await fusion.runGatedWrite(run, raw, plan.fused.text); await fusion.finalize(run, gate.ok); notifyResult(pi, "Build", run, `Immutable gate ${gate.ok ? "PASS" : "FAIL"}`, gate.ok);
      } else if (role === "reviewer" || role === "security-reviewer") {
        const result = await fusion.runReviewPair(run, role, raw); const ok = reviewPassed(result.envelope); await fusion.finalize(run, ok, { verdict: result.envelope.verdict }); notifyResult(pi, `${role} ${result.envelope.verdict}`, run, `${result.fused.text}\n\nAuthoritative envelope: ${result.envelope.verdict}`, ok);
      } else if (role === "documenter") {
        const result = await fusion.runFusedDocumentation(run, raw, "Focused documentation request; verify repository state before editing."); await fusion.finalize(run, true); notifyResult(pi, "Document", run, result.fused.text);
      } else {
        const result = await fusion.fusePair(run, role, raw);
        if (role === "planner") {
          await ensureGitignoreKor(ctx.cwd);
          const planPath = await writeWorkspacePlan(run, result.fused.text);
          await fusion.finalize(run, true, { fusedMarkdown: result.fused.text, planPath });
          notifyResult(pi, "Plan", run, `${result.fused.text}\n\nWorkspace plan: \`${planPath}\``);
        } else {
          await fusion.finalize(run, true, { fusedMarkdown: result.fused.text });
          notifyResult(pi, "Scout", run, result.fused.text);
        }
      }
    } catch (error) { await fusion.finalize(run, false, { error: errorText(error) }); throw error; }
  });
  pi.registerCommand("scout", focused("scout", "scout"));
  pi.registerCommand("plan", focused("plan", "planner"));
  pi.registerCommand("build", focused("build", "builder"));
  pi.registerCommand("review", focused("review", "reviewer"));
  pi.registerCommand("security", focused("security", "security-reviewer"));
  pi.registerCommand("document", focused("document", "documenter"));

  pi.registerCommand("parallel", command("parallel", "Run read-only logical fusion cells under physical budgets", async (raw, ctx, fusion, signal) => {
    const tokens = words(raw); const roles = parseRoles(option(tokens, "agents"), DEFAULT_PARALLEL); const task = tokens.join(" "); if (!task) throw new Error("Usage: /parallel [--agents scout,planner] <task>");
    if (roles.some((role) => !READ_ONLY_ROLES.has(role))) throw new Error("parallel rejects writer topologies; no overlapping write-capable agents");
    const run = await fusion.createRun(ctx.cwd, "parallel", task, signal);
    try {
      const cells = await mapWithConcurrencyLimit(roles, run.profile.config.maxParallel, (role) => role === "reviewer" || role === "security-reviewer" ? fusion.runReviewPair(run, role, task, role) : fusion.fusePair(run, role, task, role));
      await fusion.finalize(run, true, { roles }); notifyResult(pi, "Parallel fusion cells", run, cells.map((cell, index) => `## ${roles[index]}\n${cell.fused.text}`).join("\n\n"));
    } catch (error) { await fusion.finalize(run, false, { roles, error: errorText(error) }); throw error; }
  }));

  pi.registerCommand("debate", command("debate", "Fuse every participant/round and finish with pair-plus-reducer judging", async (raw, ctx, fusion, signal) => {
    const tokens = words(raw); const roles = parseRoles(option(tokens, "agents"), ["planner", "security-reviewer"]); const rounds = positive(option(tokens, "rounds"), "rounds", 1, 5, 2); const topic = tokens.join(" "); if (!topic) throw new Error("Usage: /debate [--agents planner,security-reviewer] [--rounds 2] <topic>");
    if (roles.length < 2 || roles.some((role) => !READ_ONLY_ROLES.has(role))) throw new Error("debate requires at least two read-only roles");
    const run = await fusion.createRun(ctx.cwd, "debate", topic, signal);
    const latestPositions = new Map<RoleName, string>();
    let runningSummary = "";
    try {
      for (let round = 1; round <= rounds; round++) {
        const positions = await mapWithConcurrencyLimit(roles, run.profile.config.maxParallel, (role) => fusion.fusePair(
          run, role,
          `Debate ${topic}. Round ${round}. Steel-man and rebut using the curated handoff below (latest positions + running summary only).\n\nRUNNING SUMMARY:\n${runningSummary || "(none)"}\n\nLATEST POSITIONS:\n${[...latestPositions.entries()].map(([name, text]) => `### ${name}\n${text}`).join("\n\n") || "(none)"}`,
          `debate/round-${round}/${role}`,
        ));
        for (let index = 0; index < roles.length; index += 1) latestPositions.set(roles[index], positions[index].fused.text);
        const joined = [...latestPositions.entries()].map(([name, text]) => `${name}: ${text}`).join("\n");
        runningSummary = `After round ${round}: ${joined.slice(0, 4_000)}`;
        await writeArtifact(run, `debate/round-${round}/summary.md`, `${runningSummary}\n`);
      }
      const judge = await fusion.fusePair(run, "planner", `Fresh judge: decide this debate from latest fused positions and the running summary. Preserve steel-manned dissent and uncertainty.\nTOPIC: ${topic}\n\nRUNNING SUMMARY:\n${runningSummary}\n\nLATEST POSITIONS:\n${[...latestPositions.entries()].map(([name, text]) => `### ${name}\n${text}`).join("\n\n")}`, "debate/judge");
      await fusion.finalize(run, true, { rounds, participants: roles, freshJudge: true, fusedMarkdown: judge.fused.text }); notifyResult(pi, "Debate verdict", run, judge.fused.text);
    } catch (error) { await fusion.finalize(run, false, { rounds, participants: roles, error: errorText(error) }); throw error; }
  }));

  pi.registerCommand("coordinate", command("coordinate", "Run fused scout/planner, immutable gated writer, claim verify, dual reviews, corrections, and fused documentation", async (raw, ctx, fusion, signal) => {
    const tokens = words(raw);
    const capRaw = option(tokens, "corrections");
    const fromPlan = option(tokens, "from-plan");
    const planOnly = tokens.includes("--plan-only");
    if (planOnly) tokens.splice(tokens.indexOf("--plan-only"), 1);
    const task = tokens.join(" ");
    if (!task && !fromPlan) throw new Error("Usage: /coordinate [--corrections 2] [--plan-only] [--from-plan <file>] <task>");
    const run = await fusion.createRun(ctx.cwd, "coordinate", task || `from-plan ${fromPlan}`, signal);
    const cap = positive(capRaw, "corrections", 0, 5, run.profile.config.maxCorrections);
    try {
      let planText = "";
      if (fromPlan) {
        const planPath = path.resolve(ctx.cwd, fromPlan);
        if (!fs.existsSync(planPath)) throw new Error(`--from-plan file not found: ${fromPlan}`);
        planText = await fs.promises.readFile(planPath, "utf8");
        const routes = JSON.parse(await fs.promises.readFile(path.join(run.dir, "routes.json"), "utf8")) as Record<string, unknown>;
        routes.fromPlan = { path: planPath, hash: sha256(planText) };
        await writeJson(run, "routes.json", routes);
        await writeArtifact(run, "planner/fused.md", planText);
      } else {
        ctx.ui.setStatus("kor-pi", "coordinate: fused scout");
        const scout = await fusion.fusePair(run, "scout", task, "scout");
        ctx.ui.setStatus("kor-pi", "coordinate: fused planner");
        const plan = await fusion.fusePair(run, "planner", `Plan this request using fused scout evidence.\n\nREQUEST:\n${task}\n\nSCOUT:\n${scout.fused.text}`, "planner");
        planText = plan.fused.text;
      }
      await ensureGitignoreKor(ctx.cwd);
      const workspacePlan = await writeWorkspacePlan(run, planText);
      if (planOnly) {
        await fusion.finalize(run, true, { planOnly: true, planPath: workspacePlan, fusedMarkdown: planText });
        notifyResult(pi, "Coordinate plan-only", run, `Plan written for human review:\n\`${workspacePlan}\`\n\nResume with: /coordinate --from-plan ${path.relative(ctx.cwd, workspacePlan)} ${task}`);
        return;
      }
      ctx.ui.setStatus("kor-pi", "coordinate: immutable gate + one writer");
      const gate = await fusion.runGatedWrite(run, task || planText, planText, cap);
      if (!gate.ok) throw new Error("immutable gate failed; reviews and documentation skipped");
      let corrections = gate.corrections;
      let learnings = await fs.promises.readFile(path.join(run.dir, "builder/learnings.md"), "utf8").catch(() => "# Builder learnings\n\n");
      ctx.ui.setStatus("kor-pi", "coordinate: verify claims");
      let verified = await fusion.verifyClaims(run, gate.writer);
      while (verified.refuted.length) {
        if (corrections >= cap) throw new Error("correction cap exhausted after REFUTED claims");
        corrections += 1;
        const builder = run.agents.get("builder"); if (!builder) throw new Error("builder role missing");
        const writer = await fusion.runLane(run, {
          role: builder, lane: "builder", stage: `claim-correction-${corrections}`, allowWrite: true, persistWriterSession: true,
          task: fusion.buildReviewCorrectionPrompt({
            request: task || planText, fusedPlan: planText, learnings,
            correctness: { verdict: "FAIL", findings: [], evidence: ["claim verification"], requiredFixes: verified.refuted.map((item) => item.claim), residualRisk: "refuted claims", laneVerdicts: { architect: "FAIL", builder: "FAIL" }, authoritative: true },
            security: { verdict: "PASS", findings: [], evidence: ["n/a"], requiredFixes: [], residualRisk: "n/a", laneVerdicts: { architect: "PASS", builder: "PASS" }, authoritative: true },
          }) + `\n\nREFUTED CLAIMS:\n${JSON.stringify(verified.refuted, null, 2)}`,
        });
        if (writer.exitCode !== 0) throw new Error("claim correction writer failed");
        const rerun = await runUvGate(gate.path, run.cwd, run.signal, gate.digest);
        await writeArtifact(run, `builder/gate-claim-correction-${corrections}.txt`, `exit ${rerun.code}\n${rerun.stdout}${rerun.stderr}`);
        if (rerun.code !== 0) throw new Error("immutable gate failed after claim correction");
        verified = await fusion.verifyClaims(run, writer);
      }
      let changeset = await fusion.collectChangeSet(run);
      const acceptance = extractAcceptanceCriteria(planText);
      let correctness: ReviewResult; let security: ReviewResult;
      while (true) {
        ctx.ui.setStatus("kor-pi", "coordinate: dual correctness + security reviews");
        const reviewTaskBase = [
          `REQUEST:\n${task || "(from approved plan)"}`,
          `ACCEPTANCE CRITERIA:\n${acceptance}`,
          `GATE: GREEN digest #${gate.digest.slice(0, 12)}`,
          `STATUS:\n${changeset.status || "(empty)"}`,
          `DIFFSTAT:\n${changeset.stat || "(empty)"}`,
          `DIFF:\n${changeset.diff || "(empty)"}`,
        ].join("\n\n");
        [correctness, security] = await Promise.all([
          fusion.runReviewPair(run, "reviewer", `Review the code-computed changeset against the plan acceptance criteria and green gate.\n\n${reviewTaskBase}`, `reviewer/round-${corrections + 1}`),
          fusion.runReviewPair(run, "security-reviewer", `Security-review the code-computed changeset, trust boundaries, process handling and dependencies.\n\n${reviewTaskBase}`, `security-reviewer/round-${corrections + 1}`),
        ]);
        if (reviewPassed(correctness.envelope) && reviewPassed(security.envelope)) break;
        if (corrections >= cap) throw new Error("correction cap exhausted; documentation skipped because fused review envelope failed");
        corrections += 1;
        const builder = run.agents.get("builder"); if (!builder) throw new Error("builder role missing");
        learnings = `${learnings}- Review correction ${corrections}: correctness=${correctness.envelope.verdict}; security=${security.envelope.verdict}\n`;
        await writeArtifact(run, "builder/learnings.md", learnings);
        const writer = await fusion.runLane(run, {
          role: builder, lane: "builder", stage: `review-correction-${corrections}`, allowWrite: true, persistWriterSession: true,
          task: fusion.buildReviewCorrectionPrompt({
            request: task || planText, fusedPlan: planText, learnings,
            correctness: correctness.envelope, security: security.envelope, changesetStat: changeset.stat,
          }),
        });
        if (writer.exitCode !== 0) throw new Error("review correction writer failed");
        const rerun = await runUvGate(gate.path, run.cwd, run.signal, gate.digest); await writeArtifact(run, `builder/gate-review-correction-${corrections}.txt`, `exit ${rerun.code}\n${rerun.stdout}${rerun.stderr}`); if (rerun.code !== 0) throw new Error("immutable gate failed after review correction");
        changeset = await fusion.collectChangeSet(run);
        learnings = `${learnings}- Post-correction changeset: ${changeset.stat.trim() || "(empty)"}\n`;
        await writeArtifact(run, "builder/learnings.md", learnings);
      }
      const docs = await fusion.runFusedDocumentation(run, task || planText, `Gate PASS; correctness ${correctness.envelope.verdict}; security ${security.envelope.verdict}`, { path: gate.path, digest: gate.digest });
      const documentationCompleted = docs.writer.exitCode === 0 && Boolean(docs.writer.text.trim());
      if (!coordinateCompletionSatisfied(gate.ok, correctness.envelope, security.envelope, documentationCompleted)) throw new Error("coordinate completion contract failed closed");
      await writeArtifact(run, "repository-validation.txt", "Immutable gate and both evidence-bearing authoritative review envelopes passed after fused documentation.\n");
      const completionRule = `gate=0; correctness/security=${PASSING_VERDICTS.join(" or ")} with evidence; no unresolved fixes; documentation success`;
      await fusion.finalize(run, true, { corrections, correctness: correctness.envelope.verdict, security: security.envelope.verdict, documentation: "completed", completionRule, documenterCall: docs.writer.callId, planPath: workspacePlan });
      const findings = [...correctness.envelope.findings, ...security.envelope.findings];
      const count = (severity: string) => findings.filter((finding) => finding.severity === severity).length;
      notifyResult(pi, "Coordinate PASS", run, `Profile: ${run.profile.name}\nGate: PASS\nCorrectness: ${correctness.envelope.verdict}\nSecurity: ${security.envelope.verdict}\nDocumentation: completed\nPlan: ${workspacePlan}`, true, { gateDigest: gate.digest, gateBaseline: "RED", gateFinal: "GREEN", verdict: "PASS", blocker: count("BLOCKER"), high: count("HIGH"), medium: count("MEDIUM"), low: count("LOW") });
    } catch (error) { await fusion.finalize(run, false, { error: errorText(error), documentation: "skipped unless prior stages passed" }); throw error; }
  }));

  pi.registerCommand("kor-replay", {
    description: "Re-render a finished run's mission report from events.jsonl + summary.json",
    handler: async (raw, ctx) => {
      const dir = raw.trim();
      if (!dir) { ctx.ui.notify("Usage: /kor-replay <run-dir>", "error"); return; }
      const runDir = path.resolve(ctx.cwd, dir);
      const summaryPath = path.join(runDir, "summary.json");
      const reportPath = path.join(runDir, "report.md");
      if (!fs.existsSync(summaryPath)) { ctx.ui.notify(`summary.json missing in ${runDir}`, "error"); return; }
      const summary = JSON.parse(await fs.promises.readFile(summaryPath, "utf8")) as Record<string, unknown>;
      let report = fs.existsSync(reportPath) ? await fs.promises.readFile(reportPath, "utf8") : "";
      if (!report) {
        const callsPath = path.join(runDir, "calls.jsonl");
        const calls = fs.existsSync(callsPath)
          ? (await fs.promises.readFile(callsPath, "utf8")).split("\n").filter(Boolean).map((line) => JSON.parse(line) as {
            id: string; role: string; lane: string; stage: string; model: string; durationMs: number;
            usage: { input: number; output: number; cost: number; turns: number }; exitCode: number;
          })
          : [];
        report = buildMissionReport({
          workflow: String(summary.workflow ?? "replay"),
          profile: String(summary.profile ?? "sota"),
          ok: Boolean(summary.ok),
          startedAt: String(summary.startedAt ?? ""),
          finishedAt: String(summary.finishedAt ?? ""),
          calls,
          fusionReceipts: [],
          artifactNames: await listArtifactNames(runDir),
        });
      }
      pi.sendMessage({
        customType: "kor-pi",
        content: report,
        display: true,
        details: { ok: Boolean(summary.ok), workflow: "kor-replay", runId: path.basename(runDir), artifactsDir: runDir, profile: String(summary.profile ?? "sota"), replay: true },
      });
    },
  });

  pi.registerCommand("team", {
    description: "Deterministic team workflow help; orchestration never delegates to the host model",
    handler: async (raw, ctx) => {
      const choice = raw.trim();
      ctx.ui.notify(choice ? `Use extension-owned /${choice}. /team does not ask the host to improvise orchestration.` : "Deterministic workflows: /parallel, /debate, /coordinate. Focused topologies: /scout, /plan, /build, /review, /security, /document.", "info");
    },
  });

  const ToolTask = Type.Object({ agent: StringEnum(ROLE_NAMES), task: Type.String(), cwd: Type.Optional(Type.String()) });
  pi.registerTool({
    name: "subagent", label: "Kor Fusion Team",
    description: "Execute kor role topologies. A role is a logical two-lane fusion cell, never a model or lane selector. Project resources require explicit trust and approval.",
    parameters: Type.Object({ agent: Type.Optional(StringEnum(ROLE_NAMES)), task: Type.Optional(Type.String()), tasks: Type.Optional(Type.Array(ToolTask, { maxItems: 8 })), chain: Type.Optional(Type.Array(ToolTask, { maxItems: 8 })), agentScope: Type.Optional(StringEnum(["user", "project", "both"] as const)) }),
    async execute(_id, params, signal, _update, ctx) {
      const modes = Number(Boolean(params.agent && params.task)) + Number(Boolean(params.tasks?.length)) + Number(Boolean(params.chain?.length));
      if (modes !== 1) throw new Error("provide exactly one single, parallel, or chain mode");
      const scope = params.agentScope ?? "user";
      if (scope !== "user") {
        if (!ctx.isProjectTrusted()) throw new Error("project resources require Pi project trust");
        if (!ctx.hasUI && process.env.KOR_PI_APPROVE_PROJECT_RESOURCES !== "1") throw new Error("headless project resources require user-set KOR_PI_APPROVE_PROJECT_RESOURCES=1");
        if (ctx.hasUI && !(await ctx.ui.confirm("Trust project-controlled kor-pi resources?", "Project config may select a profile and reduce tools only; it cannot redefine models or topology."))) throw new Error("project resources not approved");
      }
      const fusion = new FusionKernel(options()); const results: Array<{ agent: string; text: string; artifactsDir: string }> = [];
      const execute = async (item: { agent: RoleName; task: string; cwd?: string }) => {
        const run = await fusion.createRun(item.cwd ?? ctx.cwd, `subagent-${item.agent}`, item.task, signal, { allowProjectConfig: scope !== "user", projectTrusted: scope !== "user" });
        let text: string;
        if (item.agent === "builder") {
          const plan = await fusion.fusePair(run, "planner", `Plan implementation: ${item.task}`, "planner");
          const gate = await fusion.runGatedWrite(run, item.task, plan.fused.text);
          text = `Gated builder ${gate.ok ? "PASS" : "FAIL"}; corrections=${gate.corrections}`;
        } else if (item.agent === "documenter") {
          const documented = await fusion.runFusedDocumentation(run, item.task, "Focused typed-tool documentation request; inspect actual state.");
          text = documented.fused.text;
        } else if (item.agent === "reviewer" || item.agent === "security-reviewer") {
          const reviewed = await fusion.runReviewPair(run, item.agent, item.task);
          text = `${reviewed.fused.text}\n\nAuthoritative envelope: ${reviewed.envelope.verdict}`;
          if (!reviewPassed(reviewed.envelope)) throw new Error(`${item.agent} authoritative envelope failed`);
        } else {
          const fused = await fusion.fusePair(run, item.agent, item.task);
          text = fused.fused.text;
        }
        await fusion.finalize(run, true); results.push({ agent: item.agent, text, artifactsDir: run.dir }); return text;
      };
      if (params.agent && params.task) await execute({ agent: params.agent, task: params.task });
      else if (params.tasks) {
        const roles = params.tasks.map((item) => item.agent); if (roles.some((role) => !READ_ONLY_ROLES.has(role))) throw new Error("parallel typed-tool mode rejects writer overlap");
        await mapWithConcurrencyLimit(params.tasks, 4, execute);
      } else if (params.chain) {
        let previous = ""; for (const item of params.chain) previous = await execute({ ...item, task: item.task.replace(/\{previous\}/g, previous) });
      }
      return { content: [{ type: "text", text: results.map((item) => `## ${item.agent}\n${item.text}\nArtifacts: ${item.artifactsDir}`).join("\n\n") }], details: { mode: params.tasks ? "parallel" : params.chain ? "chain" : "single", results } };
    },
  });
}
