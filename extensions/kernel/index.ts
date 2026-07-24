import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import {
  type AgentConfig,
  type LaneConfig,
  type LaneName,
  type ResolvedProfile,
  type ResolveOptions,
  type RoleName,
  type ThinkingLevel,
  discoverAgents,
  intersectTools,
  resolveRunProfile,
} from "../config.ts";
import { getMissionUiMode, missionEvents, redactPreview, type KorEvent } from "../tui/events.ts";
import {
  activityPhrase,
  agreementSignal,
  appendLearningBullet,
  buildCorrectionPrompt,
  collapseToolEvents,
  extractClaims,
  formatFusionReceipt,
  parseFusionHeader,
  reducerLaneForStage,
  reducerOrder,
  truncateWithNote,
  DIFF_TRUNCATION_CHARS,
  type ClaimVerdict,
  type ChangeSet,
  type FusionSummary,
} from "./intelligence.ts";
import { buildMissionReport, listArtifactNames } from "./report.ts";

export const READ_ONLY_TOOLS = ["read", "grep", "find", "ls"] as const;
export {
  activityPhrase,
  agreementSignal,
  buildCorrectionPrompt,
  collapseToolEvents,
  extractClaims,
  formatFusionReceipt,
  parseFusionHeader,
  reducerOrder,
} from "./intelligence.ts";
export const PASSING_VERDICTS = ["PASS", "PASS WITH NOTES"] as const;
export type ReviewVerdict = "PASS" | "PASS WITH NOTES" | "FAIL";

export interface Usage { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number; turns: number; }
export interface ProcessResult { code: number; stdout: string; stderr: string; timedOut: boolean; cancelled: boolean; }
export interface LaneResult {
  role: RoleName | "reducer" | "validator" | "judge";
  lane: LaneName;
  model: string;
  thinking: ThinkingLevel;
  tools: string[];
  text: string;
  stderr: string;
  exitCode: number;
  stopReason?: string;
  errorMessage?: string;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
  usage: Usage;
  attempt: number;
  callId: string;
}
export interface PairResult { architect: LaneResult; builder: LaneResult; partial: boolean; }
export interface FusedResult extends PairResult { fused: LaneResult; provenancePath: string; }
export interface ReviewFinding { severity: "BLOCKER" | "HIGH" | "MEDIUM" | "LOW"; summary: string; evidence: string; requiredFix: string; }
export interface ReviewContract { verdict: ReviewVerdict; findings: ReviewFinding[]; evidence: string[]; requiredFixes: string[]; residualRisk: string; }
export interface ReviewEnvelope extends ReviewContract { laneVerdicts: { architect: ReviewVerdict; builder: ReviewVerdict }; authoritative: true; }
export interface ReviewResult extends FusedResult { envelope: ReviewEnvelope; }
export interface GateResult { ok: boolean; path: string; digest: string; baseline: ProcessResult; final: ProcessResult; writer: LaneResult; corrections: number; }
export interface ClaimVerificationResult { claims: ClaimVerdict[]; refuted: ClaimVerdict[]; path: string; }
export interface FusionReceipt { stage: string; summary: FusionSummary; order: ["a", "b"] | ["b", "a"]; reducerLane: LaneName; }

export interface RunContext {
  id: string;
  cwd: string;
  workflow: string;
  dir: string;
  profile: ResolvedProfile;
  agents: Map<RoleName, AgentConfig>;
  signal?: AbortSignal;
  callCount: number;
  calls: CallRecord[];
  semaphore: Semaphore;
  writerActive: boolean;
  startedAt: string;
  eventSequence: number;
  writerSessionId?: string;
  activityBuffers: Map<string, string[]>;
  activityLastEmit: Map<string, number>;
  fusionReceipts: FusionReceipt[];
  stageStartedAt: Map<string, number>;
  envelopes: Array<{ stage: string; verdict: string; laneVerdicts?: { architect: string; builder: string }; blocker?: number; high?: number; requiredFixes?: number }>;
  gateMeta?: { digest?: string; baseline?: string; final?: string; corrections?: number };
  changesetStat?: string;
  requestText: string;
}
interface CallRecord {
  id: string;
  timestamp: string;
  role: string;
  lane: LaneName;
  stage: string;
  model: string;
  thinking: string;
  tools: string[];
  attempt: number;
  exitCode: number;
  durationMs: number;
  usage: Usage;
  retry: boolean;
}
interface RunLaneOptions {
  role: AgentConfig;
  lane: LaneName;
  task: string;
  stage: string;
  tools?: string[];
  allowWrite?: boolean;
  attempt?: number;
  systemPrompt?: string;
  thinkingOverride?: ThinkingLevel;
  persistWriterSession?: boolean;
  skipLaneBrief?: boolean;
}

const ROOT = fs.existsSync("/tmp") ? "/tmp" : os.tmpdir();
export const MAX_CAPTURE_BYTES = 8 * 1024 * 1024;
export const MAX_JSONL_LINE_BYTES = 1024 * 1024;
const OUTPUT_TRUNCATED = "\n[kor-pi: output truncated at 8 MiB]\n";
const WRITE_TOOLS = new Set(["write", "edit"]);
const REVIEW_SEVERITY = { LOW: 1, MEDIUM: 2, HIGH: 3, BLOCKER: 4 } as const;
const PROVIDER_EXTENSIONS: Record<string, string> = {
  "claude-bridge": path.join(getAgentDir(), "npm", "node_modules", "pi-claude-bridge", "src", "index.ts"),
  "claude-agent-sdk": path.join(getAgentDir(), "npm", "node_modules", "claude-agent-sdk-pi", "index.ts"),
};
export function providerExtensionPath(provider: string): string | undefined {
  return PROVIDER_EXTENSIONS[provider];
}

/** The kernel is the sole event emitter; views subscribe without influencing execution. */
function emit(run: RunContext, kind: KorEvent["kind"], payload: Record<string, unknown>): void {
  run.eventSequence += 1;
  const event = {
    kind, runId: run.id, workflow: run.workflow, timestamp: new Date().toISOString(), sequence: run.eventSequence, payload,
  } as KorEvent;
  missionEvents.publish(event);
  void appendArtifact(run, "events.jsonl", `${JSON.stringify(event)}\n`).catch(() => {
    /* persistence is best-effort; live bus already delivered */
  });
}

function toolEventLabel(event: { toolName?: string; args?: Record<string, unknown> }): string {
  const args = event.args && typeof event.args === "object"
    ? Object.values(event.args).find((value): value is string => typeof value === "string")
    : undefined;
  return redactPreview(`${event.toolName ?? "tool"}${args ? ` ${args}` : ""}`, 160);
}

function emitLaneActivity(run: RunContext, callId: string, phrase?: string): void {
  const labels = run.activityBuffers.get(callId) ?? [];
  const trail = collapseToolEvents(labels);
  const now = Date.now();
  const last = run.activityLastEmit.get(callId) ?? 0;
  if (now - last < 250 && !phrase) return;
  run.activityLastEmit.set(callId, now);
  emit(run, "lane-activity", { callId, trail, phrase });
}

export class Semaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  readonly limit: number;
  constructor(limit: number) { this.limit = limit; if (!Number.isInteger(limit) || limit < 1) throw new Error("concurrency limit must be positive"); }
  async acquire(): Promise<() => void> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.active += 1;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active -= 1;
      this.waiters.shift()?.();
    };
  }
}

export function sha256(value: string | Buffer): string { return createHash("sha256").update(value).digest("hex"); }
export function secureKey(value: string): string {
  const label = path.basename(value).replace(/[^a-z0-9._-]/gi, "-").slice(0, 24) || "root";
  return `${label}-${sha256(value).slice(0, 20)}`;
}
export function ensurePrivateDirectory(dir: string): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  return dir;
}
async function artifactLocation(runOrDir: RunContext | string, name: string): Promise<{ parent: string; target: string }> {
  const dir = path.resolve(typeof runOrDir === "string" ? runOrDir : runOrDir.dir);
  if (!name.trim() || path.isAbsolute(name) || name.split(/[\\/]/).includes("..")) throw new Error(`unsafe artifact name: ${name}`);
  const target = path.resolve(dir, name);
  if (target === dir || !target.startsWith(`${dir}${path.sep}`)) throw new Error(`unsafe artifact name: ${name}`);
  const parent = path.dirname(target);
  const rootStat = await fs.promises.lstat(dir);
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) throw new Error(`unsafe artifact root: ${name}`);
  const realDir = await fs.promises.realpath(dir);
  let cursor = dir;
  for (const part of path.relative(dir, parent).split(path.sep).filter(Boolean)) {
    cursor = path.join(cursor, part);
    try { await fs.promises.mkdir(cursor, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    const stat = await fs.promises.lstat(cursor);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error(`unsafe artifact parent: ${name}`);
    const realCursor = await fs.promises.realpath(cursor);
    if (realCursor !== realDir && !realCursor.startsWith(`${realDir}${path.sep}`)) throw new Error(`unsafe artifact parent: ${name}`);
    await fs.promises.chmod(cursor, 0o700);
  }
  return { parent, target };
}

export async function writeArtifact(runOrDir: RunContext | string, name: string, value: string | Buffer): Promise<string> {
  const { parent, target } = await artifactLocation(runOrDir, name);
  const temporary = path.join(parent, `.${path.basename(name)}.${randomUUID()}.tmp`);
  const handle = await fs.promises.open(temporary, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o600);
  try { await handle.writeFile(value); await handle.sync(); }
  catch (error) { await handle.close().catch(() => {}); await fs.promises.rm(temporary, { force: true }); throw error; }
  await handle.close();
  try {
    const existing = await fs.promises.lstat(target);
    if (existing.isSymbolicLink() || !existing.isFile()) throw new Error(`unsafe artifact target: ${name}`);
    await fs.promises.rename(temporary, target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") await fs.promises.rename(temporary, target);
    else { await fs.promises.rm(temporary, { force: true }); throw error; }
  }
  await fs.promises.chmod(target, 0o600);
  return target;
}

async function appendArtifact(runOrDir: RunContext | string, name: string, value: string): Promise<void> {
  const { target } = await artifactLocation(runOrDir, name);
  const handle = await fs.promises.open(target, fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_NOFOLLOW, 0o600);
  try { await handle.writeFile(value); } finally { await handle.close(); }
  await fs.promises.chmod(target, 0o600);
}

export async function writeJson(runOrDir: RunContext | string, name: string, value: unknown): Promise<string> {
  return writeArtifact(runOrDir, name, `${JSON.stringify(value, null, 2)}\n`);
}
export async function sealArtifact(file: string): Promise<string> {
  const body = await fs.promises.readFile(file);
  const digest = sha256(body);
  await fs.promises.chmod(file, 0o400);
  return digest;
}
export async function verifySeal(file: string, digest: string): Promise<Buffer> {
  const body = await fs.promises.readFile(file);
  if (sha256(body) !== digest) throw new Error(`immutable gate integrity failure: ${file}`);
  return body;
}

export function terminateProcessTree(proc: ReturnType<typeof spawn>): void {
  if (!proc.pid) return;
  const signal = (value: NodeJS.Signals): boolean => {
    if (process.platform !== "win32") { try { process.kill(-proc.pid!, value); return true; } catch { /* group already gone */ } }
    if (proc.exitCode === null) { try { return proc.kill(value); } catch { /* process already gone */ } }
    return false;
  };
  if (signal("SIGTERM")) setTimeout(() => signal("SIGKILL"), 1_000).unref();
}
class BoundedOutput {
  private readonly chunks: Buffer[] = [];
  private bytes = 0;
  private truncated = false;
  append(value: string | Buffer): void {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    const remaining = MAX_CAPTURE_BYTES - this.bytes;
    if (remaining > 0) { const kept = chunk.subarray(0, remaining); this.chunks.push(kept); this.bytes += kept.length; }
    if (chunk.length > remaining) this.truncated = true;
  }
  text(): string { return `${Buffer.concat(this.chunks).toString("utf8")}${this.truncated ? OUTPUT_TRUNCATED : ""}`; }
}

export function runProcess(command: string, args: string[], options: { cwd: string; timeoutMs: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv }): Promise<ProcessResult> {
  return new Promise((resolve) => {
    const stdout = new BoundedOutput(); const stderr = new BoundedOutput();
    let timedOut = false; let cancelled = false; let done = false;
    const proc = spawn(command, args, { cwd: options.cwd, shell: false, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"], env: options.env ?? process.env });
    const cancel = () => { cancelled = true; terminateProcessTree(proc); };
    const timer = setTimeout(() => { timedOut = true; terminateProcessTree(proc); }, Math.max(1, options.timeoutMs));
    const finish = (code: number) => {
      if (done) return; done = true; clearTimeout(timer); options.signal?.removeEventListener("abort", cancel); terminateProcessTree(proc);
      resolve({ code: timedOut ? 124 : cancelled ? 130 : code, stdout: stdout.text(), stderr: stderr.text(), timedOut, cancelled });
    };
    proc.stdout?.on("data", (chunk) => stdout.append(chunk));
    proc.stderr?.on("data", (chunk) => stderr.append(chunk));
    proc.on("error", (error) => { stderr.append(`${error instanceof Error ? error.message : String(error)}\n`); finish(127); });
    proc.on("close", (code) => finish(code ?? 1));
    if (options.signal?.aborted) cancel(); else options.signal?.addEventListener("abort", cancel, { once: true });
  });
}
export async function runUvGate(file: string, cwd: string, signal?: AbortSignal, digest?: string): Promise<ProcessResult> {
  if (!digest) return runProcess("uv", ["run", file], { cwd, timeoutMs: 120_000, signal });
  const body = await verifySeal(file, digest);
  const snapshot = path.join(path.dirname(file), `.gate-${randomUUID()}.py`);
  await fs.promises.writeFile(snapshot, body, { mode: 0o400, flag: "wx" });
  try {
    const result = await runProcess("uv", ["run", snapshot], { cwd, timeoutMs: 120_000, signal });
    await verifySeal(file, digest);
    return result;
  } finally {
    await fs.promises.chmod(snapshot, 0o600).catch(() => {});
    await fs.promises.rm(snapshot, { force: true });
  }
}
export function gateHarnessError(result: ProcessResult): string | undefined {
  if (result.cancelled || result.code === 130) return "gate execution cancelled";
  if (result.timedOut || result.code === 124) return "gate harness timed out";
  if (result.code === 127 || /ENOENT|not found/i.test(result.stderr)) return `gate harness could not execute uv: ${result.stderr.trim()}`;
  return undefined;
}

function piInvocation(args: string[]): { command: string; args: string[] } {
  const script = process.argv[1];
  const looksLikePiRunner = Boolean(script && (/pi-coding-agent/.test(script) || /(?:^|[/\\])pi(?:\.[cm]?js)?$/.test(script)));
  if (script && looksLikePiRunner && !script.startsWith("/$bunfs/") && fs.existsSync(script)) return { command: process.execPath, args: [script, ...args] };
  return /^(node|bun)(\.exe)?$/i.test(path.basename(process.execPath)) ? { command: "pi", args } : { command: process.execPath, args };
}
interface AssistantMessage {
  role?: string;
  content?: Array<{ type?: string; text?: string }>;
  usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; cost?: { total?: number } };
  stopReason?: string;
  errorMessage?: string;
}
function finalText(message: AssistantMessage): string | undefined {
  if (message.role !== "assistant" || !Array.isArray(message.content)) return undefined;
  const parts = message.content.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text as string);
  return parts.length ? parts.join("\n") : undefined;
}
function resultSucceeded(result: LaneResult): boolean {
  return result.exitCode === 0 && !["error", "aborted"].includes(result.stopReason ?? "") && result.text.trim().length > 0;
}
function errorFor(result: LaneResult): string { return result.errorMessage || result.stderr.trim() || `exit ${result.exitCode}`; }
function roleThinking(run: RunContext, role: RoleName, lane: LaneName | "reducer" | "verifier"): ThinkingLevel {
  const tuned = run.profile.config.roles[role]?.thinking?.[lane === "verifier" ? "verifier" : lane === "reducer" ? "reducer" : lane];
  if (tuned) return tuned;
  if (lane === "reducer" || lane === "verifier") return "medium";
  return lane === "builder" ? run.profile.builder.thinking : run.profile.architect.thinking;
}
function effectiveTools(role: AgentConfig, lane: LaneName, allowWrite: boolean): string[] {
  const tools = [...role.tools];
  if (lane === "builder" && allowWrite) return tools;
  const readOnly = tools.filter((tool) => !WRITE_TOOLS.has(tool));
  // Review lanes retain shell for non-destructive tests; bash is explicitly not a sandbox.
  if (role.name === "reviewer" || role.name === "security-reviewer") return readOnly;
  return readOnly.filter((tool) => tool !== "bash");
}
function callModel(run: RunContext, lane: LaneName): LaneConfig { return run.profile[lane]; }
function usesPlannerGeneratorCritic(roleName: RoleName, stage: string): boolean {
  if (roleName !== "planner") return false;
  if (stage.includes("symmetric")) return false;
  return stage === "planner" || stage.startsWith("planner/");
}

export class FusionKernel {
  readonly resolveOptions: ResolveOptions;
  lastRun?: RunContext;
  constructor(resolveOptions: ResolveOptions = {}) { this.resolveOptions = resolveOptions; }

  async createRun(cwd: string, workflow: string, request: string, signal?: AbortSignal, overrides: ResolveOptions = {}): Promise<RunContext> {
    const profile = resolveRunProfile(cwd, { ...this.resolveOptions, ...overrides });
    const discovery = discoverAgents(cwd, "user");
    const id = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`;
    const dir = await fs.promises.mkdtemp(path.join(ROOT, `kor-pi-${id}-`));
    await fs.promises.chmod(dir, 0o700);
    const run: RunContext = {
      id, cwd: path.resolve(cwd), workflow, dir, profile,
      agents: new Map(discovery.agents.map((agent) => [agent.name, agent])),
      signal, callCount: 0, calls: [], semaphore: new Semaphore(profile.config.maxParallel), writerActive: false,
      startedAt: new Date().toISOString(), eventSequence: 0,
      activityBuffers: new Map(), activityLastEmit: new Map(), fusionReceipts: [], stageStartedAt: new Map(),
      envelopes: [], requestText: request,
    };
    this.lastRun = run;
    await Promise.all([
      writeArtifact(run, "request.md", `# ${workflow}\n\n${request}\n`),
      writeJson(run, "config.json", { version: 2, workflow, configPaths: profile.configPaths, configDigest: sha256(JSON.stringify(profile.config)) }),
      writeJson(run, "routes.json", {
        version: 2,
        profile: profile.name,
        selectionSource: profile.selectionSource,
        lanes: {
          architect: { model: profile.architect.model, family: profile.architect.family, thinking: profile.architect.thinking, source: profile.architect.source },
          builder: { model: profile.builder.model, family: profile.builder.family, thinking: profile.builder.thinking, source: profile.builder.source },
        },
        topologies: Object.fromEntries([...run.agents].map(([name, agent]) => [name, { topology: agent.topology, tools: agent.tools }])),
        trustSources: profile.configPaths,
        warnings: profile.warnings,
        ui: { mode: getMissionUiMode(), deck: "kor-mission-deck" },
        frozenAt: run.startedAt,
        reducerPolicy: { anonymized: true, orderSeededByRunId: true, alternatesFamily: true },
      }),
      writeJson(run, "manifest.json", { id, workflow, cwd: run.cwd, createdAt: run.startedAt, partial: false }),
      writeArtifact(run, "calls.jsonl", ""),
      writeArtifact(run, "events.jsonl", ""),
    ]);
    emit(run, "run-start", {
      profile: profile.name, architect: profile.architect.model, builder: profile.builder.model,
      maxCalls: profile.config.maxWorkflowCalls, maxParallel: profile.config.maxParallel, artifactsDir: run.dir,
    });
    return run;
  }

  private reserve(run: RunContext, stage: string): void {
    if (run.signal?.aborted) throw new Error(`run cancelled before ${stage}`);
    if (run.callCount >= run.profile.config.maxWorkflowCalls) throw new Error(`physical model-call budget exhausted before ${stage}; no excess child started`);
    run.callCount += 1;
    emit(run, "budget", { used: run.callCount, max: run.profile.config.maxWorkflowCalls, stage });
  }

  async runLane(run: RunContext, options: RunLaneOptions): Promise<LaneResult> {
    this.reserve(run, options.stage);
    const release = await run.semaphore.acquire();
    const attempt = options.attempt ?? 1;
    const model = callModel(run, options.lane);
    const thinkingLane: LaneName | "reducer" | "verifier" = options.thinkingOverride
      ? options.lane
      : options.stage.includes("reducer") ? "reducer"
        : options.stage.includes("verify-claims") ? "verifier"
          : options.role.name === "builder" && options.lane === "builder" ? "builder"
            : options.lane;
    const thinking = options.thinkingOverride ?? roleThinking(run, options.role.name, thinkingLane);
    const tools = options.tools ?? effectiveTools(options.role, options.lane, Boolean(options.allowWrite));
    const wantsWrite = tools.some((tool) => WRITE_TOOLS.has(tool));
    if (wantsWrite && (!options.allowWrite || options.lane !== "builder" || !["builder", "documenter"].includes(options.role.name))) {
      release(); throw new Error(`one-writer invariant rejected ${options.role.name}/${options.lane}`);
    }
    if (wantsWrite && run.writerActive) { release(); throw new Error(`concurrent writer overlap rejected`); }
    if (wantsWrite) run.writerActive = true;
    const callId = randomUUID();
    run.activityBuffers.set(callId, []);
    const phrase = activityPhrase({
      stage: options.stage, role: options.role.name, lane: options.lane, status: "starting",
      brief: options.lane === "architect" ? options.role.briefs.architect : options.role.briefs.builder,
    });
    emit(run, "lane-spawn", {
      callId, stage: options.stage, lane: options.lane, role: options.role.name, model: model.model,
      thinking, tools, attempt, activityPhrase: phrase,
    });
    const args = ["--mode", "json", "-p", "--no-skills", "--no-extensions", "--no-context-files"];
    if (options.persistWriterSession) {
      if (run.writerSessionId) args.push("--session", run.writerSessionId);
    } else {
      args.push("--no-session");
    }
    const extension = PROVIDER_EXTENSIONS[model.model.split("/")[0]];
    if (extension && fs.existsSync(extension)) args.push("--extension", extension);
    args.push("--model", model.model, "--thinking", thinking, "--tools", tools.join(","));
    const promptDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kor-pi-prompt-"));
    const promptPath = path.join(promptDir, "system.md");
    const brief = options.skipLaneBrief ? "" : (options.lane === "architect" ? options.role.briefs.architect : options.role.briefs.builder);
    const system = options.systemPrompt ?? [
      `You are the ${options.lane.toUpperCase()} compute lane executing the ${options.role.name.toUpperCase()} role.`,
      `Your lane identity is compute provenance, not a role identity. Follow the role contract exactly.`,
      options.role.systemPrompt,
      brief ? `Lane brief:\n${brief}` : "",
    ].filter(Boolean).join("\n\n");
    await fs.promises.writeFile(promptPath, system, { mode: 0o600 });
    args.push("--append-system-prompt", promptPath, `Task: ${options.task}`);
    const started = Date.now();
    let buffered = ""; let text = ""; let stopReason: string | undefined; let errorMessage: string | undefined;
    const usage: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 };
    try {
      const invocation = piInvocation(args);
      const result = await new Promise<ProcessResult>((resolve) => {
        const stderr = new BoundedOutput(); let timedOut = false; let cancelled = false; let settled = false;
        const child = spawn(invocation.command, invocation.args, { cwd: run.cwd, shell: false, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PI_OFFLINE: "1" } });
        const parse = (line: string) => {
          if (!line.trim()) return;
          let event: Record<string, unknown>; try { event = JSON.parse(line) as Record<string, unknown>; } catch { return; }
          if (event.type === "session" && typeof event.id === "string" && options.persistWriterSession && !run.writerSessionId) {
            run.writerSessionId = event.id;
          }
          if (event.type === "message_update" && (event.message as AssistantMessage | undefined)?.role === "assistant") {
            const update = (event.assistantMessageEvent ?? {}) as { type?: string; delta?: string };
            if (update.type === "thinking_delta") emit(run, "lane-stream", { callId, state: "thinking", preview: redactPreview(update.delta) });
            else if (update.type === "text_delta") emit(run, "lane-stream", { callId, state: "responding", preview: redactPreview(update.delta) });
            else if (update.type === "toolcall_delta") emit(run, "lane-stream", { callId, state: "responding", preview: "preparing tool call" });
            return;
          }
          if (event.type === "tool_execution_start" || event.type === "tool_execution_update" || event.type === "tool_execution_end") {
            const phase = event.type === "tool_execution_start" ? "start" : event.type === "tool_execution_end" ? "end" : "update";
            const label = toolEventLabel(event as { toolName?: string; args?: Record<string, unknown> });
            emit(run, "lane-tool", { callId, phase, label });
            const buffer = run.activityBuffers.get(callId) ?? [];
            if (phase === "start" || phase === "end") {
              buffer.push(label);
              run.activityBuffers.set(callId, buffer.slice(-30));
              emitLaneActivity(run, callId, phrase);
            }
            return;
          }
          if (event.type === "agent_settled") {
            emit(run, "lane-stream", { callId, state: "settled", preview: "agent settled" });
            return;
          }
          if (event.type !== "message_end" || !event.message) return;
          const message = event.message as AssistantMessage;
          const candidate = finalText(message); if (candidate !== undefined) text = candidate;
          if (message.role === "assistant") {
            // Usage is counted exactly once from message_end; streamed deltas never touch the ledger.
            usage.turns += 1; usage.input += message.usage?.input ?? 0; usage.output += message.usage?.output ?? 0;
            usage.cacheRead += message.usage?.cacheRead ?? 0; usage.cacheWrite += message.usage?.cacheWrite ?? 0; usage.cost += message.usage?.cost?.total ?? 0;
            stopReason = message.stopReason ?? stopReason; errorMessage = message.errorMessage ?? errorMessage;
          }
        };
        const cancel = () => { cancelled = true; terminateProcessTree(child); };
        const timer = setTimeout(() => { timedOut = true; terminateProcessTree(child); }, run.profile.config.timeoutSeconds * 1000);
        const parseBounded = (line: string) => {
          if (Buffer.byteLength(line) <= MAX_JSONL_LINE_BYTES) parse(line);
          else stderr.append(`[kor-pi: oversized JSONL event discarded]\n`);
        };
        const finish = (code: number) => {
          if (settled) return; settled = true; clearTimeout(timer); run.signal?.removeEventListener("abort", cancel); terminateProcessTree(child);
          if (buffered.trim()) parseBounded(buffered);
          resolve({ code: timedOut ? 124 : cancelled ? 130 : code, stdout: "", stderr: stderr.text(), timedOut, cancelled });
        };
        child.stdout?.on("data", (chunk) => {
          buffered += String(chunk); const lines = buffered.split("\n"); buffered = lines.pop() ?? ""; lines.forEach(parseBounded);
          if (Buffer.byteLength(buffered) > MAX_JSONL_LINE_BYTES) { buffered = ""; stderr.append(`[kor-pi: oversized JSONL event discarded]\n`); }
        });
        child.stderr?.on("data", (chunk) => stderr.append(chunk));
        child.on("error", (error) => { stderr.append(`${error instanceof Error ? error.message : String(error)}\n`); finish(127); });
        child.on("close", (code) => finish(code ?? 1));
        if (run.signal?.aborted) cancel(); else run.signal?.addEventListener("abort", cancel, { once: true });
      });
      const laneResult: LaneResult = {
        role: options.role.name, lane: options.lane, model: model.model, thinking, tools, text, stderr: result.stderr,
        exitCode: result.code, stopReason, errorMessage, timedOut: result.timedOut, cancelled: result.cancelled,
        durationMs: Date.now() - started, usage, attempt, callId,
      };
      const call: CallRecord = {
        id: callId, timestamp: new Date().toISOString(), role: options.role.name, lane: options.lane, stage: options.stage,
        model: model.model, thinking, tools, attempt, exitCode: laneResult.exitCode, durationMs: laneResult.durationMs, usage, retry: attempt > 1,
      };
      run.calls.push(call);
      await appendArtifact(run, "calls.jsonl", `${JSON.stringify(call)}\n`);
      emit(run, "lane-done", {
        callId, exitCode: laneResult.exitCode, durationMs: laneResult.durationMs, usage,
        timedOut: laneResult.timedOut, cancelled: laneResult.cancelled, stopReason: laneResult.stopReason,
      });
      return laneResult;
    } finally {
      if (wantsWrite) run.writerActive = false;
      release();
      await fs.promises.rm(promptDir, { recursive: true, force: true });
    }
  }

  private agent(run: RunContext, role: RoleName): AgentConfig {
    const agent = run.agents.get(role); if (!agent) throw new Error(`unknown role ${role}`); return agent;
  }
  private async laneWithRetry(run: RunContext, options: RunLaneOptions): Promise<LaneResult> {
    const first = await this.runLane(run, { ...options, attempt: 1 });
    if (resultSucceeded(first)) return first;
    emit(run, "lane-retry", { callId: first.callId, stage: options.stage, attempt: 2 });
    const second = await this.runLane(run, { ...options, attempt: 2, stage: `${options.stage}-retry` });
    if (!resultSucceeded(second)) throw new Error(`${options.role.name}/${options.lane} failed after exactly one retry: ${errorFor(second)}`);
    return second;
  }

  async runPair(run: RunContext, roleName: RoleName, task: string, stage: string = roleName): Promise<PairResult> {
    const role = this.agent(run, roleName);
    const tools = effectiveTools(role, "architect", false);
    run.stageStartedAt.set(stage, Date.now());
    emit(run, "stage-start", { stage, role: roleName, topology: role.topology });
    try {
      if (usesPlannerGeneratorCritic(roleName, stage)) {
        return await this.runPlannerGeneratorCritic(run, role, task, stage, tools);
      }
      const architectTask = roleName === "scout"
        ? `${task}\n\nLane focus: breadth map — architecture, conventions, tests, risks.`
        : task;
      const builderTask = roleName === "scout"
        ? `${task}\n\nLane focus: depth trace — exact feature path and touch points end-to-end.`
        : task;
      const [architect, builder] = await Promise.all([
        this.laneWithRetry(run, { role, lane: "architect", task: architectTask, stage: `${stage}-architect`, tools }),
        this.laneWithRetry(run, { role, lane: "builder", task: builderTask, stage: `${stage}-builder`, tools }),
      ]);
      await Promise.all([
        writeArtifact(run, `${stage}/architect.${role.topology === "fused-review" ? "json" : "md"}`, architect.text),
        writeArtifact(run, `${stage}/builder.${role.topology === "fused-review" ? "json" : "md"}`, builder.text),
      ]);
      return { architect, builder, partial: false };
    } catch (error) {
      emit(run, "stage-done", { stage, ok: false, durationMs: Date.now() - (run.stageStartedAt.get(stage) ?? Date.now()), cost: 0 });
      throw error;
    }
  }

  private async runPlannerGeneratorCritic(run: RunContext, role: AgentConfig, task: string, stage: string, tools: string[]): Promise<PairResult> {
    const author = await this.laneWithRetry(run, {
      role, lane: "architect", tools, stage: `${stage}-architect`,
      task: `${task}\n\nAuthor a complete implementation-ready plan.`,
    });
    await writeArtifact(run, `${stage}/architect.md`, author.text);
    const critique = await this.laneWithRetry(run, {
      role, lane: "builder", tools, stage: `${stage}-builder-red-team`,
      task: `${task}\n\nRed-team this plan. Attack missing behavior, wrong assumptions, format/API errors, and cheaper alternatives. List numbered objections with evidence.\n\nPLAN UNDER REVIEW:\n${author.text}`,
    });
    await writeArtifact(run, `${stage}/builder.md`, critique.text);
    const revised = await this.laneWithRetry(run, {
      role, lane: "architect", tools, stage: `${stage}-architect-revise`,
      task: `${task}\n\nRevise the plan addressing each rebuttal explicitly. Keep what still holds.\n\nORIGINAL PLAN:\n${author.text}\n\nREBUTTALS:\n${critique.text}`,
    });
    await writeArtifact(run, `${stage}/architect-revised.md`, revised.text);
    // Both lanes contribute: critique is the builder artifact; revised plan is the architect artifact for reduction.
    return { architect: revised, builder: critique, partial: false };
  }

  async reducePair(
    run: RunContext,
    roleName: RoleName,
    pair: PairResult,
    stage: string = roleName,
    instruction = "Fuse these independent results",
    options: { pinNonAuthoring?: boolean; verdictBearing?: boolean } = {},
  ): Promise<LaneResult> {
    const role = this.agent(run, roleName);
    emit(run, "reduce-start", { stage, role: roleName });
    const agreement = agreementSignal(pair.architect.text, pair.builder.text);
    await writeJson(run, `${stage}/agreement.json`, agreement);
    let working = pair;
    if (options.verdictBearing && !agreement.highAgreement) {
      const tools = effectiveTools(role, "architect", false);
      const [architectRebuttal, builderRebuttal] = await Promise.all([
        this.laneWithRetry(run, {
          role, lane: "architect", tools, stage: `${stage}-cross-exam-architect`,
          task: `Cross-examination: file a brief rebuttal to the other lane's artifact. Drop claims you cannot defend.\n\nYOUR ARTIFACT:\n${pair.architect.text}\n\nOTHER ARTIFACT:\n${pair.builder.text}`,
        }),
        this.laneWithRetry(run, {
          role, lane: "builder", tools, stage: `${stage}-cross-exam-builder`,
          task: `Cross-examination: file a brief rebuttal to the other lane's artifact. Drop claims you cannot defend.\n\nYOUR ARTIFACT:\n${pair.builder.text}\n\nOTHER ARTIFACT:\n${pair.architect.text}`,
        }),
      ]);
      working = {
        architect: { ...pair.architect, text: `${pair.architect.text}\n\n## Rebuttal\n${architectRebuttal.text}` },
        builder: { ...pair.builder, text: `${pair.builder.text}\n\n## Rebuttal\n${builderRebuttal.text}` },
        partial: false,
      };
    }
    const order = reducerOrder(run.id, stage);
    const reducerLane = reducerLaneForStage(run.id, stage, Boolean(options.pinNonAuthoring));
    const sourceA = order[0] === "a" ? working.architect : working.builder;
    const sourceB = order[0] === "a" ? working.builder : working.architect;
    const agreementHint = agreement.highAgreement
      ? "Sources show high structural agreement. Confirm-and-merge; keep genuine residual divergence."
      : "Sources show material divergence. Adjudicate carefully with evidence; never consensus-wash.";
    const thinkingOverride = agreement.highAgreement
      ? roleThinking(run, roleName, "reducer")
      : callModel(run, reducerLane).thinking;
    const reducerRole: AgentConfig = { ...role, name: roleName, tools: [...READ_ONLY_TOOLS] };
    const task = [
      `${instruction}`,
      agreementHint,
      "Emit a strict JSON header FIRST (single object, no prose before it):",
      '{"consensus":n,"conflicts":[{"topic","resolution","evidence"}],"aOnly":n,"bOnly":n,"discarded":[{"claim","reason"}]}',
      "Then write the narrative. Refer to sources only as [SOURCE A] and [SOURCE B]. Never invent model or lane identities.",
      "",
      "[SOURCE A]",
      sourceA.text,
      "",
      "[SOURCE B]",
      sourceB.text,
    ].join("\n");
    const fused = await this.runLane(run, {
      role: reducerRole, lane: reducerLane, task, stage: `${stage}-reducer`, tools: [...READ_ONLY_TOOLS],
      thinkingOverride, skipLaneBrief: true,
      systemPrompt: `You are a fresh read-only fusion reducer. You did not participate in either worker transcript. Sources are anonymized. Never consensus-wash disagreement. Attribute only as [SOURCE A]/[SOURCE B].`,
    });
    if (!resultSucceeded(fused)) {
      emit(run, "reduce-done", { stage, callId: fused.callId, ok: false });
      emit(run, "stage-done", { stage, ok: false });
      throw new Error(`${stage} reducer failed: ${errorFor(fused)}`);
    }
    let summary: FusionSummary;
    try {
      summary = parseFusionHeader(fused.text).summary;
    } catch (error) {
      emit(run, "reduce-done", { stage, callId: fused.callId, ok: false });
      emit(run, "stage-done", { stage, ok: false });
      throw error;
    }
    const receipt = formatFusionReceipt(stage, summary);
    run.fusionReceipts.push({ stage, summary, order, reducerLane });
    const routesPath = path.join(run.dir, "routes.json");
    try {
      const routes = JSON.parse(await fs.promises.readFile(routesPath, "utf8")) as Record<string, unknown>;
      const reductions = (routes.reductions as Record<string, unknown> | undefined) ?? {};
      reductions[stage] = {
        order, reducerLane, reducerModel: fused.model,
        mapping: order[0] === "a"
          ? { A: { lane: "architect", model: working.architect.model }, B: { lane: "builder", model: working.builder.model } }
          : { A: { lane: "builder", model: working.builder.model }, B: { lane: "architect", model: working.architect.model } },
        agreement,
      };
      routes.reductions = reductions;
      await writeJson(run, "routes.json", routes);
    } catch { /* routes enrichment is best-effort */ }
    const stageCost = run.calls.filter((call) => call.stage.startsWith(stage)).reduce((sum, call) => sum + call.usage.cost, 0);
    emit(run, "reduce-done", { stage, callId: fused.callId, ok: true, fusion: summary, receipt });
    emit(run, "stage-done", { stage, ok: true, durationMs: Date.now() - (run.stageStartedAt.get(stage) ?? Date.now()), cost: stageCost });
    return fused;
  }

  async fusePair(run: RunContext, roleName: RoleName, task: string, stage: string = roleName): Promise<FusedResult> {
    const pair = await this.runPair(run, roleName, task, stage);
    const fused = await this.reducePair(run, roleName, pair, stage);
    const fusedPath = await writeArtifact(run, `${stage}/fused.md`, fused.text);
    const receipt = run.fusionReceipts.find((item) => item.stage === stage);
    const mapping = receipt?.order[0] === "b"
      ? { aLane: "builder" as const, bLane: "architect" as const }
      : { aLane: "architect" as const, bLane: "builder" as const };
    const provenance = {
      role: roleName, profile: run.profile.name, freshReducer: true, partial: false, degraded: false,
      anonymized: true,
      sourceOrder: receipt?.order ?? ["a", "b"],
      sourceMapping: {
        A: { lane: mapping.aLane, model: mapping.aLane === "architect" ? pair.architect.model : pair.builder.model },
        B: { lane: mapping.bLane, model: mapping.bLane === "architect" ? pair.architect.model : pair.builder.model },
      },
      fusion: receipt?.summary,
      workers: [
        { lane: "architect", model: pair.architect.model, callId: pair.architect.callId, artifact: `${stage}/architect.md`, hash: sha256(pair.architect.text) },
        { lane: "builder", model: pair.builder.model, callId: pair.builder.callId, artifact: `${stage}/builder.md`, hash: sha256(pair.builder.text) },
      ],
      reducer: { lane: receipt?.reducerLane ?? "architect", model: fused.model, callId: fused.callId, artifact: path.relative(run.dir, fusedPath), hash: sha256(fused.text) },
      consensus: receipt?.summary.consensus ?? 0,
      architectOnly: receipt?.order[0] === "a" ? receipt.summary.aOnly : receipt?.summary.bOnly,
      builderOnly: receipt?.order[0] === "a" ? receipt?.summary.bOnly : receipt?.summary.aOnly,
      conflicts: receipt?.summary.conflicts ?? [],
      discarded: receipt?.summary.discarded ?? [],
      retries: run.calls.filter((call) => call.stage.startsWith(stage) && call.retry).map((call) => call.id),
    };
    const provenancePath = await writeJson(run, `${stage}/provenance.json`, provenance);
    return { ...pair, fused, provenancePath };
  }

  async opinion(run: RunContext, task: string): Promise<PairResult> {
    try {
      const pair = await this.runPair(run, "planner", task, "opinion");
      emit(run, "stage-done", { stage: "opinion", ok: true });
      return pair;
    }
    catch (error) {
      await writeJson(run, "summary.json", { ok: false, partial: true, workflow: "opinion", error: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  async runReviewPair(run: RunContext, roleName: "reviewer" | "security-reviewer", task: string, stage: string = roleName): Promise<ReviewResult> {
    const contract = `Return ONLY strict JSON: {"verdict":"PASS|PASS WITH NOTES|FAIL","findings":[{"severity":"BLOCKER|HIGH|MEDIUM|LOW","summary":"...","evidence":"path:line observed fact","requiredFix":"..."}],"evidence":["observed check and result"],"requiredFixes":["..."],"residualRisk":"..."}. Evidence and residualRisk must each be non-empty. A BLOCKER/HIGH or unresolved required fix requires FAIL.`;
    const pair = await this.runPair(run, roleName, `${task}\n\n${contract}`, stage);
    const architectReview = parseReviewContract(pair.architect.text);
    const builderReview = parseReviewContract(pair.builder.text);
    const envelope = buildReviewEnvelope(architectReview, builderReview);
    const severities = { blocker: 0, high: 0, medium: 0, low: 0 };
    for (const finding of envelope.findings) severities[finding.severity.toLowerCase() as keyof typeof severities] += 1;
    const envelopeEvent = { stage, verdict: envelope.verdict, ...severities, requiredFixes: envelope.requiredFixes.length, laneVerdicts: envelope.laneVerdicts };
    run.envelopes.push(envelopeEvent);
    emit(run, "envelope", envelopeEvent);
    await Promise.all([
      writeJson(run, `${stage}/architect.json`, architectReview),
      writeJson(run, `${stage}/builder.json`, builderReview),
      writeJson(run, `${stage}/envelope.json`, envelope),
    ]);
    const fused = await this.reducePair(
      run, roleName, pair, stage,
      `Explain and deduplicate the authoritative review envelope below without removing, dismissing, or downgrading any BLOCKER/HIGH finding or required fix. Envelope verdict remains ${envelope.verdict}.\n\n${JSON.stringify(envelope, null, 2)}`,
      { pinNonAuthoring: true, verdictBearing: true },
    );
    await writeJson(run, `${stage}/fused.json`, { envelope, narrative: fused.text });
    const provenancePath = await writeJson(run, `${stage}/provenance.json`, {
      role: roleName, authoritativeEnvelope: true, laneVerdicts: envelope.laneVerdicts, envelopeVerdict: envelope.verdict,
      architect: { model: pair.architect.model, callId: pair.architect.callId, hash: sha256(pair.architect.text) },
      builder: { model: pair.builder.model, callId: pair.builder.callId, hash: sha256(pair.builder.text) },
      reducer: { model: fused.model, callId: fused.callId, mayDowngrade: false, pinnedNonAuthoring: true }, partial: false, degraded: false,
    });
    return { ...pair, fused, provenancePath, envelope };
  }

  async runGatedWrite(run: RunContext, task: string, fusedPlan: string, correctionLimit = run.profile.config.maxCorrections): Promise<GateResult> {
    if (!Number.isInteger(correctionLimit) || correctionLimit < 0 || correctionLimit > 5) throw new Error(`invalid gated-write correction limit`);
    emit(run, "stage-start", { stage: "gate", role: "builder", topology: "gated-write" });
    const builder = this.agent(run, "builder");
    let validator: LaneResult | undefined;
    let script = "";
    let validatorFeedback = "";
    for (let attempt = 1; attempt <= 2; attempt++) {
      validator = await this.runLane(run, {
        role: builder, lane: "architect", stage: attempt === 1 ? "builder-validator" : "builder-validator-retry", tools: [...READ_ONLY_TOOLS], attempt,
        task: `Design a deterministic local uv single-file PYTHON acceptance gate BEFORE mutation. The gate is stored OUTSIDE the target repository and is executed with cwd set to the target root, so it MUST resolve target files from Path.cwd() / os.getcwd(), NEVER from __file__ or the gate's parent. The target may use any language: Python must inspect files and may call that language's test command with subprocess. Return JSON {"gate":"complete syntactically valid Python source","criteria":["..."]}; the gate value must never be prose. It must be non-destructive, baseline RED now, and become green only when this request is complete.${validatorFeedback}\n\nREQUEST:\n${task}\n\nFUSED PLAN:\n${fusedPlan}`,
        systemPrompt: `You are the immutable acceptance-gate validator. You are read-only. The gate is executable Python even for non-Python repositories. Never substitute prose for source code.`,
      });
      if (!resultSucceeded(validator)) {
        validatorFeedback = `\n\nThe prior validator call failed: ${errorFor(validator)}. Correct it on this one retry.`;
        continue;
      }
      try {
        const parsed = parseJsonObject(validator.text);
        const candidate = normalizeGate(String(parsed.gate ?? ""));
        if (/__file__/.test(candidate)) {
          validatorFeedback = `\n\nYour prior gate incorrectly resolved the target from __file__. The gate lives outside the repository. Use Path.cwd() as ROOT and correct it on this one retry.`;
          continue;
        }
        const candidatePath = await writeArtifact(run, `builder/gate-candidate-${attempt}.py`, candidate);
        const syntax = await runProcess("python3", ["-m", "py_compile", candidatePath], { cwd: run.cwd, timeoutMs: 30_000, signal: run.signal });
        if (syntax.code !== 0) {
          validatorFeedback = `\n\nYour prior gate was not syntactically valid Python:\n${syntax.stderr}. Return corrected executable Python on this one retry.`;
          continue;
        }
        script = candidate;
        break;
      } catch (error) {
        validatorFeedback = `\n\nYour prior response could not be parsed as the required gate JSON: ${error instanceof Error ? error.message : String(error)}. Correct it on this one retry.`;
      }
    }
    if (!validator || !script) throw new Error(`validator failed after exactly one retry: ${validatorFeedback.trim()}`);
    await writeArtifact(run, "builder/validator.md", validator.text);
    const gatePath = await writeArtifact(run, "builder/gate.py", script);
    const digest = await sealArtifact(gatePath);
    emit(run, "gate-sealed", { stage: "builder", digest });
    const baseline = await runUvGate(gatePath, run.cwd, run.signal, digest);
    await writeArtifact(run, "builder/gate-baseline.txt", formatProcess(baseline));
    emit(run, "gate-run", { round: 0, phase: "baseline", color: baseline.code === 0 ? "GREEN" : "RED", exitCode: baseline.code, digest });
    const harnessError = gateHarnessError(baseline); if (harnessError) throw new Error(harnessError);
    if (baseline.code === 0) throw new Error(`acceptance gate did not establish immutable RED baseline`);

    let corrections = 0;
    let learnings = "# Builder learnings\n\n";
    await writeArtifact(run, "builder/learnings.md", learnings);
    let prompt = `Implement the request completely. You are the only writer. The immutable acceptance gate is external to the repository; do not search for or alter it. Run repository checks. Emit numbered CLAIM: lines for each validation assertion.\n\nREQUEST:\n${task}\n\nFUSED PLAN:\n${fusedPlan}`;
    let writer: LaneResult | undefined;
    let final: ProcessResult = baseline;
    while (corrections <= correctionLimit) {
      const round = corrections + 1;
      emit(run, "writer-round", { round, corrections, stage: `builder-round-${round}` });
      writer = await this.runLane(run, {
        role: builder, lane: "builder", stage: `builder-round-${round}`, task: prompt, allowWrite: true,
        persistWriterSession: true,
      });
      if (!resultSucceeded(writer)) throw new Error(`builder writer failed: ${errorFor(writer)}`);
      await writeArtifact(run, `builder/round-${round}.md`, writer.text);
      final = await runUvGate(gatePath, run.cwd, run.signal, digest);
      await writeArtifact(run, `builder/gate-round-${round}.txt`, formatProcess(final));
      emit(run, "gate-run", { round, phase: "final", color: final.code === 0 ? "GREEN" : "RED", exitCode: final.code, digest });
      const failure = gateHarnessError(final); if (failure) throw new Error(failure);
      if (final.code === 0) break;
      if (corrections >= correctionLimit) throw new Error(`correction cap exhausted while immutable gate remains red`);
      const status = await runProcess("git", ["status", "--short"], { cwd: run.cwd, timeoutMs: 30_000, signal: run.signal });
      learnings = appendLearningBullet(learnings, `Round ${round}: gate exit ${final.code}; files touched: ${status.stdout.trim() || "(none reported)"}; avoid repeating the same failed approach.`);
      await writeArtifact(run, "builder/learnings.md", learnings);
      corrections += 1;
      prompt = buildCorrectionPrompt({
        request: task, fusedPlan, learnings, gateFailure: formatProcess(final), round: corrections + 1,
      });
    }
    run.gateMeta = { digest, baseline: "RED", final: final.code === 0 ? "GREEN" : "RED", corrections };
    emit(run, "stage-done", { stage: "gate", ok: final.code === 0 });
    return { ok: final.code === 0, path: gatePath, digest, baseline, final, writer: writer as LaneResult, corrections };
  }

  async collectChangeSet(run: RunContext): Promise<ChangeSet> {
    const status = await runProcess("git", ["status", "--short"], { cwd: run.cwd, timeoutMs: 30_000, signal: run.signal });
    if (status.code !== 0 && /not a git repository/i.test(`${status.stderr}${status.stdout}`)) {
      const listing = await runProcess("ls", ["-la"], { cwd: run.cwd, timeoutMs: 15_000, signal: run.signal });
      const changeset: ChangeSet = { status: listing.stdout, stat: "(non-git workspace; file listing)", diff: "", warning: "non-git workspace; reviewers receive mtime listing" };
      await writeArtifact(run, "builder/changeset-status.txt", changeset.status || "(empty)");
      await writeArtifact(run, "builder/changeset-stat.txt", `${changeset.warning}\n${changeset.stat}\n`);
      run.changesetStat = changeset.stat;
      return changeset;
    }
    const stat = await runProcess("git", ["diff", "--stat", "HEAD"], { cwd: run.cwd, timeoutMs: 30_000, signal: run.signal });
    const diffRaw = await runProcess("git", ["diff", "HEAD"], { cwd: run.cwd, timeoutMs: 60_000, signal: run.signal });
    const untrackedList = await runProcess("git", ["ls-files", "--others", "--exclude-standard"], { cwd: run.cwd, timeoutMs: 30_000, signal: run.signal });
    const untrackedPaths = untrackedList.stdout.split("\n").map((line) => line.trim()).filter(Boolean);
    const untrackedPatches: string[] = [];
    for (const file of untrackedPaths.slice(0, 40)) {
      const nullDevice = process.platform === "win32" ? "NUL" : "/dev/null";
      const patch = await runProcess("git", ["diff", "--no-index", "--", nullDevice, file], { cwd: run.cwd, timeoutMs: 30_000, signal: run.signal });
      if (patch.stdout.trim()) untrackedPatches.push(patch.stdout.trimEnd());
      else untrackedPatches.push(`diff --git a/${file} b/${file}\nnew file\n--- /dev/null\n+++ b/${file}\n(unreadable, binary, or empty)`);
    }
    const combinedDiff = [diffRaw.stdout.trimEnd(), ...untrackedPatches].filter(Boolean).join("\n");
    const truncated = truncateWithNote(combinedDiff, DIFF_TRUNCATION_CHARS, "changeset.diff");
    let enrichedStat = stat.stdout.trimEnd();
    if (untrackedPaths.length) {
      const listing = untrackedPaths.map((entry) => ` ${entry}`).join("\n");
      enrichedStat = `${enrichedStat}${enrichedStat ? "\n\n" : ""}Untracked (${untrackedPaths.length}):\n${listing}`;
    }
    const warnings = [
      truncated.truncated ? "diff truncated" : undefined,
      untrackedPaths.length > 40 ? `untracked listing capped at 40 of ${untrackedPaths.length}` : undefined,
    ].filter(Boolean).join("; ") || undefined;
    const changeset: ChangeSet = { status: status.stdout, stat: enrichedStat, diff: truncated.text, warning: warnings };
    await writeArtifact(run, "builder/changeset-status.txt", changeset.status || "(empty status)");
    await writeArtifact(run, "builder/changeset-stat.txt", changeset.stat || "(no diffstat)");
    await writeArtifact(run, "builder/changeset.diff", changeset.diff || "(empty diff)");
    run.changesetStat = changeset.stat;
    return changeset;
  }

  async verifyClaims(run: RunContext, writerResult: LaneResult): Promise<ClaimVerificationResult> {
    run.stageStartedAt.set("verify-claims", Date.now());
    emit(run, "stage-start", { stage: "verify-claims", role: "builder", topology: "gated-write" });
    const claims = extractClaims(writerResult.text);
    await writeJson(run, "builder/claims.json", claims);
    if (!claims.length) {
      const empty: ClaimVerificationResult = { claims: [], refuted: [], path: await writeJson(run, "builder/claim-verdicts.json", []) };
      emit(run, "stage-done", { stage: "verify-claims", ok: true, durationMs: 0, cost: 0 });
      return empty;
    }
    const builder = this.agent(run, "builder");
    const verifierRole: AgentConfig = { ...builder, tools: [...READ_ONLY_TOOLS, "bash"], briefs: builder.briefs };
    const task = [
      "You are an ARCHITECT-family claim verifier, independent of the writer.",
      "For each claim, spot-check with read-only tools and at most one whitelisted verification script/command named in the claim.",
      "Return ONLY JSON array: [{\"claim\":\"...\",\"verdict\":\"CONFIRMED|REFUTED|UNVERIFIABLE\",\"evidence\":\"...\"}]",
      "UNVERIFIABLE is allowed when evidence cannot be obtained; only REFUTED forces correction.",
      "",
      "CLAIMS:",
      JSON.stringify(claims, null, 2),
      "",
      "WRITER REPORT:",
      writerResult.text,
    ].join("\n");
    const result = await this.runLane(run, {
      role: verifierRole, lane: "architect", stage: "verify-claims", tools: [...READ_ONLY_TOOLS, "bash"],
      thinkingOverride: roleThinking(run, "builder", "verifier"), skipLaneBrief: true,
      systemPrompt: "You are a cross-family claim verifier. Never mutate files. Be strict about REFUTED vs UNVERIFIABLE.",
      task,
    });
    if (!resultSucceeded(result)) throw new Error(`claim verifier failed: ${errorFor(result)}`);
    const verdicts = parseClaimVerdicts(result.text);
    if (!verdicts.length) throw new Error("claim verifier returned no verdicts");
    const refuted = verdicts.filter((item) => item.verdict === "REFUTED");
    const pathName = await writeJson(run, "builder/claim-verdicts.json", verdicts);
    emit(run, "stage-done", {
      stage: "verify-claims", ok: refuted.length === 0,
      durationMs: Date.now() - (run.stageStartedAt.get("verify-claims") ?? Date.now()),
      cost: result.usage.cost,
    });
    return { claims: verdicts, refuted, path: pathName };
  }

  buildReviewCorrectionPrompt(input: {
    request: string;
    fusedPlan: string;
    learnings: string;
    correctness: ReviewEnvelope;
    security: ReviewEnvelope;
    changesetStat?: string;
  }): string {
    return [
      "Correct every authoritative finding. Do not edit the sealed gate.",
      "",
      "ORIGINAL REQUEST:",
      input.request,
      "",
      "FUSED PLAN:",
      input.fusedPlan,
      "",
      "LEARNINGS:",
      input.learnings.trim() || "- (none yet)",
      "",
      "CHANGESET STAT:",
      input.changesetStat?.trim() || "(unavailable)",
      "",
      "CORRECTNESS ENVELOPE:",
      JSON.stringify(input.correctness, null, 2),
      "",
      "SECURITY ENVELOPE:",
      JSON.stringify(input.security, null, 2),
    ].join("\n");
  }

  async runFusedDocumentation(run: RunContext, task: string, verifiedState: string, gate?: { path: string; digest: string }): Promise<FusedResult & { writer: LaneResult }> {
    const assessment = await this.fusePair(run, "documenter", `Assess documentation needed for this verified state without editing.\n\nREQUEST:\n${task}\n\nVERIFIED STATE:\n${verifiedState}`, "documenter");
    const role = this.agent(run, "documenter");
    const writer = await this.runLane(run, { role, lane: "builder", stage: "documenter-writer", allowWrite: true, task: `Apply only this fused documentation plan. Do not alter production behavior.\n\n${assessment.fused.text}` });
    if (!resultSucceeded(writer)) throw new Error(`documenter writer failed: ${errorFor(writer)}`);
    await writeArtifact(run, "documenter/writer.md", writer.text);
    if (gate) {
      const final = await runUvGate(gate.path, run.cwd, run.signal, gate.digest);
      await writeArtifact(run, "gate-final.txt", formatProcess(final));
      emit(run, "gate-run", { round: 0, phase: "post-documentation", color: final.code === 0 ? "GREEN" : "RED", exitCode: final.code, digest: gate.digest });
      if (final.code !== 0) throw new Error(`documentation regressed immutable gate`);
    }
    return { ...assessment, writer };
  }

  async finalize(run: RunContext, ok: boolean, details: Record<string, unknown> = {}): Promise<Record<string, unknown>> {
    const usage = run.calls.reduce((sum, call) => ({
      input: sum.input + call.usage.input, output: sum.output + call.usage.output, cacheRead: sum.cacheRead + call.usage.cacheRead,
      cacheWrite: sum.cacheWrite + call.usage.cacheWrite, cost: sum.cost + call.usage.cost, turns: sum.turns + call.usage.turns,
    }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 });
    const finishedAt = new Date().toISOString();
    const artifactNames = await listArtifactNames(run.dir).catch(() => [] as string[]);
    const report = buildMissionReport({
      workflow: run.workflow, profile: run.profile.name, ok, startedAt: run.startedAt, finishedAt,
      calls: run.calls.map((call) => ({
        id: call.id, role: call.role, lane: call.lane, stage: call.stage, model: call.model,
        durationMs: call.durationMs, usage: call.usage, exitCode: call.exitCode,
      })),
      fusionReceipts: run.fusionReceipts.map((item) => ({ stage: item.stage, summary: item.summary })),
      gate: run.gateMeta, envelopes: run.envelopes, changesetStat: run.changesetStat,
      artifactNames, fusedMarkdown: typeof details.fusedMarkdown === "string" ? details.fusedMarkdown : undefined,
    });
    await writeArtifact(run, "report.md", report);
    const summary = {
      ok, workflow: run.workflow, profile: run.profile.name, startedAt: run.startedAt, finishedAt,
      calls: run.calls.length, usage, partial: !ok, failures: run.calls.filter((call) => call.exitCode !== 0).map((call) => call.id),
      fusionReceipts: run.fusionReceipts.length, ...details,
    };
    await writeJson(run, "summary.json", summary);
    if (run.signal?.aborted) emit(run, "run-cancelled", { reason: "AbortSignal", artifactsDir: run.dir });
    else emit(run, "run-done", { ok, partial: !ok, artifactsDir: run.dir, usage, calls: run.calls.length });
    return summary;
  }
}

export function parseJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*\n([\s\S]*?)```/i)?.[1];
  const candidates = [trimmed, fenced, trimmed.slice(trimmed.indexOf("{"), trimmed.lastIndexOf("}") + 1)].filter(Boolean) as string[];
  for (const candidate of candidates) { try { const value = JSON.parse(candidate); if (value && typeof value === "object" && !Array.isArray(value)) return value; } catch { /* next */ } }
  throw new Error(`model output is not a JSON object`);
}
export function parseClaimVerdicts(text: string): ClaimVerdict[] {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*\n([\s\S]*?)```/i)?.[1];
  const arraySlice = trimmed.slice(trimmed.indexOf("["), trimmed.lastIndexOf("]") + 1);
  const candidates = [trimmed, fenced, arraySlice].filter(Boolean) as string[];
  for (const candidate of candidates) {
    try {
      const value = JSON.parse(candidate) as unknown;
      const items = Array.isArray(value) ? value : (value && typeof value === "object" && Array.isArray((value as { verdicts?: unknown }).verdicts) ? (value as { verdicts: unknown[] }).verdicts : null);
      if (!items) continue;
      return items.map((item) => {
        if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("invalid claim verdict");
        const row = item as Record<string, unknown>;
        const verdict = String(row.verdict ?? "").toUpperCase();
        if (verdict !== "CONFIRMED" && verdict !== "REFUTED" && verdict !== "UNVERIFIABLE") throw new Error("invalid claim verdict value");
        return { claim: String(row.claim ?? "").trim(), verdict: verdict as ClaimVerdict["verdict"], evidence: String(row.evidence ?? "").trim() };
      });
    } catch { /* next */ }
  }
  throw new Error("claim verifier output is not a JSON array");
}
export function normalizeVerdict(value: unknown): ReviewVerdict {
  const verdict = String(value ?? "").trim().toUpperCase().replace(/[_-]/g, " ");
  if (verdict === "PASS" || verdict === "PASS WITH NOTES" || verdict === "FAIL") return verdict;
  throw new Error(`invalid review verdict`);
}
export function parseReviewContract(text: string): ReviewContract {
  const raw = parseJsonObject(text);
  const allowed = new Set(["verdict", "findings", "evidence", "requiredFixes", "residualRisk"]);
  const unknown = Object.keys(raw).filter((key) => !allowed.has(key)); if (unknown.length) throw new Error(`unknown review field(s): ${unknown.join(", ")}`);
  const verdict = normalizeVerdict(raw.verdict);
  if (!Array.isArray(raw.findings) || !Array.isArray(raw.evidence) || !Array.isArray(raw.requiredFixes) || typeof raw.residualRisk !== "string") throw new Error(`invalid review contract shape`);
  const findings = raw.findings.map((item: unknown) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error(`invalid review finding`);
    const finding = item as Record<string, unknown>;
    const findingKeys = new Set(["severity", "summary", "evidence", "requiredFix"]);
    if (Object.keys(finding).some((key) => !findingKeys.has(key))) throw new Error(`unknown review finding field`);
    const severity = String(finding.severity ?? "").toUpperCase();
    if (!Object.hasOwn(REVIEW_SEVERITY, severity) || typeof finding.summary !== "string" || !finding.summary.trim() || typeof finding.evidence !== "string" || !finding.evidence.trim() || typeof finding.requiredFix !== "string" || !finding.requiredFix.trim()) throw new Error(`invalid review finding`);
    return { severity: severity as ReviewFinding["severity"], summary: finding.summary.trim(), evidence: finding.evidence.trim(), requiredFix: finding.requiredFix.trim() };
  });
  if (raw.evidence.some((item) => typeof item !== "string" || !item.trim()) || raw.requiredFixes.some((item) => typeof item !== "string" || !item.trim())) throw new Error(`review evidence and required fixes must be non-empty strings`);
  const evidence = raw.evidence.map((item) => item.trim()); const requiredFixes = raw.requiredFixes.map((item) => item.trim());
  const residualRisk = raw.residualRisk.trim();
  if (!evidence.length || !residualRisk) throw new Error(`review cannot pass without evidence and residual-risk assessment`);
  const severe = findings.some((finding) => REVIEW_SEVERITY[finding.severity] >= REVIEW_SEVERITY.HIGH);
  if (verdict !== "FAIL" && (severe || requiredFixes.length)) throw new Error(`review attempted to downgrade blocker/high or unresolved required fix`);
  if (verdict === "PASS" && findings.length) throw new Error(`PASS with findings must be PASS WITH NOTES`);
  return { verdict, findings, evidence, requiredFixes, residualRisk };
}
export function buildReviewEnvelope(architect: ReviewContract, builder: ReviewContract): ReviewEnvelope {
  const findings = [...architect.findings, ...builder.findings];
  const requiredFixes = [...new Set([...architect.requiredFixes, ...builder.requiredFixes, ...findings.filter((finding) => REVIEW_SEVERITY[finding.severity] >= REVIEW_SEVERITY.HIGH).map((finding) => finding.requiredFix)])];
  const fail = architect.verdict === "FAIL" || builder.verdict === "FAIL" || requiredFixes.length > 0 || findings.some((finding) => REVIEW_SEVERITY[finding.severity] >= REVIEW_SEVERITY.HIGH);
  const notes = findings.length > 0 || architect.verdict === "PASS WITH NOTES" || builder.verdict === "PASS WITH NOTES";
  return {
    verdict: fail ? "FAIL" : notes ? "PASS WITH NOTES" : "PASS",
    findings, evidence: [...architect.evidence.map((item) => `[ARCHITECT] ${item}`), ...builder.evidence.map((item) => `[BUILDER] ${item}`)],
    requiredFixes, residualRisk: `[ARCHITECT] ${architect.residualRisk}\n[BUILDER] ${builder.residualRisk}`,
    laneVerdicts: { architect: architect.verdict, builder: builder.verdict }, authoritative: true,
  };
}
export function reviewPassed(envelope: ReviewEnvelope): boolean {
  return PASSING_VERDICTS.includes(envelope.verdict as (typeof PASSING_VERDICTS)[number]) && envelope.requiredFixes.length === 0 && envelope.evidence.length > 0 && Boolean(envelope.residualRisk.trim());
}
export function normalizeGate(source: string): string {
  if (!source.trim()) throw new Error(`validator did not return gate source`);
  let gate = source.trim();
  if (!gate.includes("# /// script")) gate = `# /// script\n# requires-python = \">=3.11\"\n# dependencies = []\n# ///\n${gate}`;
  return `${gate}\n`;
}
function formatProcess(result: ProcessResult): string { return `exit ${result.code}\n\n${result.stdout}${result.stderr}`; }

export async function mapWithConcurrencyLimit<T, R>(items: T[], concurrency: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  if (!items.length) return [];
  const semaphore = new Semaphore(Math.min(concurrency, items.length));
  return Promise.all(items.map(async (item, index) => { const release = await semaphore.acquire(); try { return await worker(item, index); } finally { release(); } }));
}
