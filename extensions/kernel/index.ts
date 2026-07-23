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

export const READ_ONLY_TOOLS = ["read", "grep", "find", "ls"] as const;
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
  missionEvents.publish({
    kind, runId: run.id, workflow: run.workflow, timestamp: new Date().toISOString(), sequence: run.eventSequence, payload,
  } as KorEvent);
}

function toolEventLabel(event: any): string {
  const args = event?.args && typeof event.args === "object" ? Object.values(event.args).find((value) => typeof value === "string") : undefined;
  return redactPreview(`${event?.toolName ?? "tool"}${args ? ` ${args}` : ""}`, 160);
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
function finalText(message: any): string | undefined {
  if (message?.role !== "assistant" || !Array.isArray(message.content)) return undefined;
  const parts = message.content.filter((part: any) => part.type === "text" && typeof part.text === "string").map((part: any) => part.text);
  return parts.length ? parts.join("\n") : undefined;
}
function resultSucceeded(result: LaneResult): boolean {
  return result.exitCode === 0 && !["error", "aborted"].includes(result.stopReason ?? "") && result.text.trim().length > 0;
}
function errorFor(result: LaneResult): string { return result.errorMessage || result.stderr.trim() || `exit ${result.exitCode}`; }
function roleThinking(run: RunContext, role: RoleName, lane: LaneName | "reducer"): ThinkingLevel {
  const tuned = run.profile.config.roles[role]?.thinking?.[lane];
  if (tuned) return tuned;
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
      }),
      writeJson(run, "manifest.json", { id, workflow, cwd: run.cwd, createdAt: run.startedAt, partial: false }),
      writeArtifact(run, "calls.jsonl", ""),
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
    const thinking = roleThinking(run, options.role.name, options.role.name === "builder" && options.lane === "builder" ? "builder" : options.lane);
    const tools = options.tools ?? effectiveTools(options.role, options.lane, Boolean(options.allowWrite));
    const wantsWrite = tools.some((tool) => WRITE_TOOLS.has(tool));
    if (wantsWrite && (!options.allowWrite || options.lane !== "builder" || !["builder", "documenter"].includes(options.role.name))) {
      release(); throw new Error(`one-writer invariant rejected ${options.role.name}/${options.lane}`);
    }
    if (wantsWrite && run.writerActive) { release(); throw new Error(`concurrent writer overlap rejected`); }
    if (wantsWrite) run.writerActive = true;
    const callId = randomUUID();
    emit(run, "lane-spawn", {
      callId, stage: options.stage, lane: options.lane, role: options.role.name, model: model.model,
      thinking, tools, attempt,
    });
    const args = ["--mode", "json", "-p", "--no-session", "--no-skills", "--no-extensions", "--no-context-files"];
    const extension = PROVIDER_EXTENSIONS[model.model.split("/")[0]];
    if (extension && fs.existsSync(extension)) args.push("--extension", extension);
    args.push("--model", model.model, "--thinking", thinking, "--tools", tools.join(","));
    const promptDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kor-pi-prompt-"));
    const promptPath = path.join(promptDir, "system.md");
    const system = options.systemPrompt ?? [
      `You are the ${options.lane.toUpperCase()} compute lane executing the ${options.role.name.toUpperCase()} role.`,
      `Your lane identity is compute provenance, not a role identity. Follow the role contract exactly.`,
      options.role.systemPrompt,
    ].join("\n\n");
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
          let event: any; try { event = JSON.parse(line); } catch { return; }
          if (event.type === "message_update" && event.message?.role === "assistant") {
            const update = event.assistantMessageEvent ?? {};
            if (update.type === "thinking_delta") emit(run, "lane-stream", { callId, state: "thinking", preview: redactPreview(update.delta) });
            else if (update.type === "text_delta") emit(run, "lane-stream", { callId, state: "responding", preview: redactPreview(update.delta) });
            else if (update.type === "toolcall_delta") emit(run, "lane-stream", { callId, state: "responding", preview: "preparing tool call" });
            return;
          }
          if (event.type === "tool_execution_start" || event.type === "tool_execution_update" || event.type === "tool_execution_end") {
            const phase = event.type === "tool_execution_start" ? "start" : event.type === "tool_execution_end" ? "end" : "update";
            emit(run, "lane-tool", { callId, phase, label: toolEventLabel(event) });
            return;
          }
          if (event.type === "agent_settled") {
            emit(run, "lane-stream", { callId, state: "settled", preview: "agent settled" });
            return;
          }
          if (event.type !== "message_end" || !event.message) return;
          const candidate = finalText(event.message); if (candidate !== undefined) text = candidate;
          if (event.message.role === "assistant") {
            // Usage is counted exactly once from message_end; streamed deltas never touch the ledger.
            usage.turns += 1; usage.input += event.message.usage?.input ?? 0; usage.output += event.message.usage?.output ?? 0;
            usage.cacheRead += event.message.usage?.cacheRead ?? 0; usage.cacheWrite += event.message.usage?.cacheWrite ?? 0; usage.cost += event.message.usage?.cost?.total ?? 0;
            stopReason = event.message.stopReason ?? stopReason; errorMessage = event.message.errorMessage ?? errorMessage;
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
    emit(run, "stage-start", { stage, role: roleName, topology: role.topology });
    try {
      const [architect, builder] = await Promise.all([
        this.laneWithRetry(run, { role, lane: "architect", task, stage: `${stage}-architect`, tools }),
        this.laneWithRetry(run, { role, lane: "builder", task, stage: `${stage}-builder`, tools }),
      ]);
      await Promise.all([
        writeArtifact(run, `${stage}/architect.${role.topology === "fused-review" ? "json" : "md"}`, architect.text),
        writeArtifact(run, `${stage}/builder.${role.topology === "fused-review" ? "json" : "md"}`, builder.text),
      ]);
      return { architect, builder, partial: false };
    } catch (error) {
      emit(run, "stage-done", { stage, ok: false });
      throw error;
    }
  }

  async reducePair(run: RunContext, roleName: RoleName, pair: PairResult, stage: string = roleName, instruction = "Fuse these independent results"): Promise<LaneResult> {
    const role = this.agent(run, roleName);
    emit(run, "reduce-start", { stage, role: roleName });
    const reducerRole: AgentConfig = { ...role, name: roleName, tools: [...READ_ONLY_TOOLS] };
    const task = `${instruction}. Preserve source attribution. Resolve conflicts only using evidence. Include sections: Consensus, Divergence, Retained lane-only claims, Discarded claims with reasons, Final result.\n\n[ARCHITECT ${pair.architect.model}]\n${pair.architect.text}\n\n[BUILDER ${pair.builder.model}]\n${pair.builder.text}`;
    const fused = await this.runLane(run, {
      role: reducerRole, lane: "architect", task, stage: `${stage}-reducer`, tools: [...READ_ONLY_TOOLS],
      systemPrompt: `You are a fresh read-only fusion reducer. You did not participate in either worker transcript. Never consensus-wash disagreement. Attribute [ARCHITECT] and [BUILDER] claims.`,
    });
    if (!resultSucceeded(fused)) {
      emit(run, "reduce-done", { stage, callId: fused.callId, ok: false });
      emit(run, "stage-done", { stage, ok: false });
      throw new Error(`${stage} reducer failed: ${errorFor(fused)}`);
    }
    emit(run, "reduce-done", { stage, callId: fused.callId, ok: true });
    emit(run, "stage-done", { stage, ok: true });
    return fused;
  }

  async fusePair(run: RunContext, roleName: RoleName, task: string, stage: string = roleName): Promise<FusedResult> {
    const pair = await this.runPair(run, roleName, task, stage);
    const fused = await this.reducePair(run, roleName, pair, stage);
    const fusedPath = await writeArtifact(run, `${stage}/fused.md`, fused.text);
    const provenance = {
      role: roleName, profile: run.profile.name, freshReducer: true, partial: false, degraded: false,
      workers: [
        { lane: "architect", model: pair.architect.model, callId: pair.architect.callId, artifact: `${stage}/architect.md`, hash: sha256(pair.architect.text) },
        { lane: "builder", model: pair.builder.model, callId: pair.builder.callId, artifact: `${stage}/builder.md`, hash: sha256(pair.builder.text) },
      ],
      reducer: { lane: "architect", model: fused.model, callId: fused.callId, artifact: path.relative(run.dir, fusedPath), hash: sha256(fused.text) },
      consensus: "preserved in fused artifact", architectOnly: "preserved in fused artifact", builderOnly: "preserved in fused artifact", conflicts: "resolved with attribution in fused artifact",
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
    emit(run, "envelope", { stage, verdict: envelope.verdict, ...severities, requiredFixes: envelope.requiredFixes.length });
    await Promise.all([
      writeJson(run, `${stage}/architect.json`, architectReview),
      writeJson(run, `${stage}/builder.json`, builderReview),
      writeJson(run, `${stage}/envelope.json`, envelope),
    ]);
    const fused = await this.reducePair(run, roleName, pair, stage, `Explain and deduplicate the authoritative review envelope below without removing, dismissing, or downgrading any BLOCKER/HIGH finding or required fix. Envelope verdict remains ${envelope.verdict}.\n\n${JSON.stringify(envelope, null, 2)}`);
    await writeJson(run, `${stage}/fused.json`, { envelope, narrative: fused.text });
    const provenancePath = await writeJson(run, `${stage}/provenance.json`, {
      role: roleName, authoritativeEnvelope: true, laneVerdicts: envelope.laneVerdicts, envelopeVerdict: envelope.verdict,
      architect: { model: pair.architect.model, callId: pair.architect.callId, hash: sha256(pair.architect.text) },
      builder: { model: pair.builder.model, callId: pair.builder.callId, hash: sha256(pair.builder.text) },
      reducer: { model: fused.model, callId: fused.callId, mayDowngrade: false }, partial: false, degraded: false,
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
    let prompt = `Implement the request completely. You are the only writer. The immutable acceptance gate is external to the repository; do not search for or alter it. Run repository checks.\n\nREQUEST:\n${task}\n\nFUSED PLAN:\n${fusedPlan}`;
    let writer: LaneResult | undefined;
    let final: ProcessResult = baseline;
    while (corrections <= correctionLimit) {
      emit(run, "writer-round", { round: corrections + 1, corrections, stage: `builder-round-${corrections + 1}` });
      writer = await this.runLane(run, { role: builder, lane: "builder", stage: `builder-round-${corrections + 1}`, task: prompt, allowWrite: true });
      if (!resultSucceeded(writer)) throw new Error(`builder writer failed: ${errorFor(writer)}`);
      await writeArtifact(run, `builder/round-${corrections + 1}.md`, writer.text);
      final = await runUvGate(gatePath, run.cwd, run.signal, digest);
      await writeArtifact(run, `builder/gate-round-${corrections + 1}.txt`, formatProcess(final));
      emit(run, "gate-run", { round: corrections + 1, phase: "final", color: final.code === 0 ? "GREEN" : "RED", exitCode: final.code, digest });
      const failure = gateHarnessError(final); if (failure) throw new Error(failure);
      if (final.code === 0) break;
      if (corrections >= correctionLimit) throw new Error(`correction cap exhausted while immutable gate remains red`);
      corrections += 1;
      prompt = `Correct the implementation using this exact immutable gate failure. Preserve valid work.\n\n${formatProcess(final)}`;
    }
    emit(run, "stage-done", { stage: "gate", ok: final.code === 0 });
    return { ok: final.code === 0, path: gatePath, digest, baseline, final, writer: writer as LaneResult, corrections };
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
    const summary = {
      ok, workflow: run.workflow, profile: run.profile.name, startedAt: run.startedAt, finishedAt: new Date().toISOString(),
      calls: run.calls.length, usage, partial: !ok, failures: run.calls.filter((call) => call.exitCode !== 0).map((call) => call.id), ...details,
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
