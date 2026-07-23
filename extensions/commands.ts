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
  migrateV1,
  resolveRunProfile,
  validateConfig,
  validateEffectiveConfig,
} from "./config.ts";
import {
  FusionKernel,
  PASSING_VERDICTS,
  READ_ONLY_TOOLS,
  mapWithConcurrencyLimit,
  providerExtensionPath,
  reviewPassed,
  runUvGate,
  writeArtifact,
  writeJson,
  type FusedResult,
  type ReviewEnvelope,
  type ReviewResult,
  type RunContext,
} from "./kernel/index.ts";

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
      "Harness: /opinion /fusion /auto-validate /thinking /system-prompt /fh-reset",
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
  pi.registerCommand("fusion", command("fusion", "Run two independent lanes and one fresh attributed reducer", async (raw, ctx, fusion, signal) => {
    if (!raw.trim()) throw new Error("Usage: /fusion <task>"); const run = await fusion.createRun(ctx.cwd, "fusion", raw, signal);
    try { const result = await fusion.fusePair(run, "planner", raw, "fusion"); await fusion.finalize(run, true); notifyResult(pi, "Fusion", run, result.fused.text); }
    catch (error) { await fusion.finalize(run, false, { error: errorText(error) }); throw error; }
  }));
  pi.registerCommand("auto-validate", command("auto-validate", "Fuse a plan, design immutable RED gate, and execute one gated writer", async (raw, ctx, fusion, signal) => {
    if (!raw.trim()) throw new Error("Usage: /auto-validate <task>"); const run = await fusion.createRun(ctx.cwd, "auto-validate", raw, signal);
    try {
      const plan = await fusion.fusePair(run, "planner", `Plan this implementation and define executable acceptance criteria.\n\n${raw}`, "planner");
      const gate = await fusion.runGatedWrite(run, raw, plan.fused.text); await fusion.finalize(run, gate.ok, { gateSha256: gate.digest, corrections: gate.corrections });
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
        const result = await fusion.fusePair(run, role, raw); await fusion.finalize(run, true); notifyResult(pi, role === "planner" ? "Plan" : "Scout", run, result.fused.text);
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
    const run = await fusion.createRun(ctx.cwd, "debate", topic, signal); const history: string[] = [];
    try {
      for (let round = 1; round <= rounds; round++) {
        const positions = await mapWithConcurrencyLimit(roles, run.profile.config.maxParallel, (role) => fusion.fusePair(run, role, `Debate ${topic}. Round ${round}. Steel-man and rebut using all prior complete artifacts:\n${history.join("\n")}`, `debate/round-${round}/${role}`));
        history.push(...positions.map((position) => position.fused.text));
      }
      const judge = await fusion.fusePair(run, "planner", `Fresh judge: decide this debate from every full fused position. Preserve steel-manned dissent and uncertainty.\nTOPIC: ${topic}\n${history.join("\n\n")}`, "debate/judge");
      await fusion.finalize(run, true, { rounds, participants: roles, freshJudge: true }); notifyResult(pi, "Debate verdict", run, judge.fused.text);
    } catch (error) { await fusion.finalize(run, false, { rounds, participants: roles, error: errorText(error) }); throw error; }
  }));

  pi.registerCommand("coordinate", command("coordinate", "Run fused scout/planner, immutable gated writer, dual reviews, corrections, and fused documentation", async (raw, ctx, fusion, signal) => {
    const tokens = words(raw); const capRaw = option(tokens, "corrections"); const task = tokens.join(" "); if (!task) throw new Error("Usage: /coordinate [--corrections 2] <task>");
    const run = await fusion.createRun(ctx.cwd, "coordinate", task, signal); const cap = positive(capRaw, "corrections", 0, 5, run.profile.config.maxCorrections);
    try {
      ctx.ui.setStatus("kor-pi", "coordinate: fused scout"); const scout = await fusion.fusePair(run, "scout", task, "scout");
      ctx.ui.setStatus("kor-pi", "coordinate: fused planner"); const plan = await fusion.fusePair(run, "planner", `Plan this request using fused scout evidence.\n\nREQUEST:\n${task}\n\nSCOUT:\n${scout.fused.text}`, "planner");
      ctx.ui.setStatus("kor-pi", "coordinate: immutable gate + one writer"); const gate = await fusion.runGatedWrite(run, task, plan.fused.text, cap);
      if (!gate.ok) throw new Error("immutable gate failed; reviews and documentation skipped");
      let corrections = gate.corrections; let correctness: ReviewResult; let security: ReviewResult;
      while (true) {
        ctx.ui.setStatus("kor-pi", "coordinate: dual correctness + security reviews");
        [correctness, security] = await Promise.all([
          fusion.runReviewPair(run, "reviewer", `Review actual tree against request and immutable green gate.\n${task}`, `reviewer/round-${corrections + 1}`),
          fusion.runReviewPair(run, "security-reviewer", `Security-review actual tree, trust boundaries, process handling and dependencies.\n${task}`, `security-reviewer/round-${corrections + 1}`),
        ]);
        if (reviewPassed(correctness.envelope) && reviewPassed(security.envelope)) break;
        if (corrections >= cap) throw new Error("correction cap exhausted; documentation skipped because fused review envelope failed");
        corrections += 1;
        const builder = run.agents.get("builder"); if (!builder) throw new Error("builder role missing");
        const writer = await fusion.runLane(run, { role: builder, lane: "builder", stage: `review-correction-${corrections}`, allowWrite: true, task: `Correct every authoritative finding. Do not edit the sealed gate.\nCORRECTNESS:\n${JSON.stringify(correctness.envelope)}\nSECURITY:\n${JSON.stringify(security.envelope)}` } as any);
        if (writer.exitCode !== 0) throw new Error("review correction writer failed");
        const rerun = await runUvGate(gate.path, run.cwd, run.signal, gate.digest); await writeArtifact(run, `builder/gate-review-correction-${corrections}.txt`, `exit ${rerun.code}\n${rerun.stdout}${rerun.stderr}`); if (rerun.code !== 0) throw new Error("immutable gate failed after review correction");
      }
      const docs = await fusion.runFusedDocumentation(run, task, `Gate PASS; correctness ${correctness.envelope.verdict}; security ${security.envelope.verdict}`, { path: gate.path, digest: gate.digest });
      const documentationCompleted = docs.writer.exitCode === 0 && Boolean(docs.writer.text.trim());
      if (!coordinateCompletionSatisfied(gate.ok, correctness.envelope, security.envelope, documentationCompleted)) throw new Error("coordinate completion contract failed closed");
      await writeArtifact(run, "repository-validation.txt", "Immutable gate and both evidence-bearing authoritative review envelopes passed after fused documentation.\n");
      const completionRule = `gate=0; correctness/security=${PASSING_VERDICTS.join(" or ")} with evidence; no unresolved fixes; documentation success`;
      await fusion.finalize(run, true, { corrections, correctness: correctness.envelope.verdict, security: security.envelope.verdict, documentation: "completed", completionRule, documenterCall: docs.writer.callId });
      const findings = [...correctness.envelope.findings, ...security.envelope.findings];
      const count = (severity: string) => findings.filter((finding) => finding.severity === severity).length;
      notifyResult(pi, "Coordinate PASS", run, `Profile: ${run.profile.name}\nGate: PASS\nCorrectness: ${correctness.envelope.verdict}\nSecurity: ${security.envelope.verdict}\nDocumentation: completed`, true, { gateDigest: gate.digest, gateBaseline: "RED", gateFinal: "GREEN", verdict: "PASS", blocker: count("BLOCKER"), high: count("HIGH"), medium: count("MEDIUM"), low: count("LOW") });
    } catch (error) { await fusion.finalize(run, false, { error: errorText(error), documentation: "skipped unless prior stages passed" }); throw error; }
  }));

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
