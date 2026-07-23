import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import {
  type AgentConfig,
  type KorConfig,
  type RoleRoute,
  assertToolSubset,
  loadKorConfig,
} from "../team/agents.ts";

export const READ_ONLY_TOOLS = ["read", "grep", "find", "ls"] as const;
export const ACCEPTED_REVIEW_VERDICTS = ["PASS", "PASS WITH NOTES"] as const;
export type AcceptedReviewVerdict = (typeof ACCEPTED_REVIEW_VERDICTS)[number];
export type ReviewVerdict = AcceptedReviewVerdict | "FAIL";

export interface ProcessResult {
  code: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  cancelled: boolean;
}

export interface RoutedAgentResult {
  agent: string;
  model?: string;
  thinking?: string;
  tools: string[];
  exitCode: number;
  text: string;
  stderr: string;
  stopReason?: string;
  errorMessage?: string;
  timedOut: boolean;
  cancelled: boolean;
  durationMs: number;
  usage: {
    input: number;
    output: number;
    cacheRead: number;
    cacheWrite: number;
    cost: number;
    turns: number;
  };
}

export interface ReviewFinding {
  severity: "BLOCKER" | "HIGH" | "MEDIUM" | "LOW";
  summary: string;
  evidence?: string;
  requiredFix?: string;
}

export interface ReviewContract {
  verdict: ReviewVerdict;
  findings: ReviewFinding[];
  evidence: string[];
  requiredFixes: string[];
  residualRisk: string;
}

export interface RunAgentOptions {
  cwd: string;
  agent: AgentConfig;
  task: string;
  timeoutSeconds: number;
  signal?: AbortSignal;
  toolsOverride?: readonly string[];
  modelOverride?: string;
  thinkingOverride?: string;
  systemPromptOverride?: string;
}

export interface WorkflowCancellation {
  signal: AbortSignal;
  abort: () => void;
  release: () => void;
}

export interface FusionRoutes {
  architect: Required<Pick<RoleRoute, "model" | "thinking">>;
  builder: Required<Pick<RoleRoute, "model" | "thinking">>;
  config: KorConfig;
  configPaths: string[];
}

const ARTIFACT_ROOT = fs.existsSync("/tmp") ? "/tmp" : os.tmpdir();
const KILL_GRACE_MS = 5_000;

export function secureProjectKey(cwd: string): string {
  let canonical: string;
  try { canonical = fs.realpathSync.native(path.resolve(cwd)); } catch { canonical = path.resolve(cwd); }
  const label = path.basename(canonical).replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 24) || "root";
  const digest = createHash("sha256").update(canonical).digest("hex").slice(0, 20);
  return `${label}-${digest}`;
}

export function secureModelKey(model: string): string {
  const label = model.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 32) || "model";
  const digest = createHash("sha256").update(model).digest("hex").slice(0, 20);
  return `${label}-${digest}`;
}

export function ensurePrivateDirectory(dir: string): string {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.chmodSync(dir, 0o700);
  return dir;
}

export function resolveFusionRoutes(cwd: string): FusionRoutes {
  // Fusion intentionally consumes trusted package/global routing. Repository-controlled
  // config is ignored unless a caller has separately established explicit project trust.
  const { config, paths } = loadKorConfig(cwd, { allowProjectConfig: false });
  const planner = config.roles.planner;
  const builder = config.roles.builder;
  if (!planner?.model || !planner.thinking || !builder?.model || !builder.thinking) {
    throw new Error("planner and builder routes must define model and thinking for fusion");
  }
  return {
    architect: { model: planner.model, thinking: planner.thinking },
    builder: { model: builder.model, thinking: builder.thinking },
    config,
    configPaths: paths,
  };
}

export async function createRunArtifacts(prefix = "kor-pi-"): Promise<string> {
  if (!/^kor-pi-[a-z0-9-]*$/i.test(prefix)) throw new Error(`invalid artifact prefix: ${prefix}`);
  return fs.promises.mkdtemp(path.join(ARTIFACT_ROOT, prefix));
}

export async function writeArtifact(dir: string, name: string, body: string): Promise<string> {
  if (path.isAbsolute(name) || name.split(path.sep).includes("..")) throw new Error(`unsafe artifact name: ${name}`);
  const target = path.join(dir, name);
  await fs.promises.mkdir(path.dirname(target), { recursive: true });
  await fs.promises.writeFile(target, body, { encoding: "utf8", mode: 0o600 });
  return target;
}

export async function writeJsonArtifact(dir: string, name: string, value: unknown): Promise<string> {
  return writeArtifact(dir, name, `${JSON.stringify(value, null, 2)}\n`);
}

export function routeSnapshot(config: KorConfig, roles?: string[]): Record<string, unknown> {
  const selected = roles ? new Set(roles) : null;
  return {
    version: config.version,
    maxParallel: config.maxParallel,
    timeoutSeconds: config.timeoutSeconds,
    maxCorrections: config.maxCorrections,
    roles: Object.fromEntries(Object.entries(config.roles).filter(([name]) => !selected || selected.has(name))),
  };
}

export function terminateProcessTree(proc: ReturnType<typeof spawn>): void {
  if (proc.exitCode !== null || !proc.pid) return;
  try {
    if (process.platform !== "win32") process.kill(-proc.pid, "SIGTERM");
    else proc.kill("SIGTERM");
  } catch {
    proc.kill("SIGTERM");
  }
  setTimeout(() => {
    if (proc.exitCode !== null || !proc.pid) return;
    try {
      if (process.platform !== "win32") process.kill(-proc.pid, "SIGKILL");
      else proc.kill("SIGKILL");
    } catch {
      proc.kill("SIGKILL");
    }
  }, KILL_GRACE_MS).unref();
}

export function runProcess(
  command: string,
  args: string[],
  options: { cwd: string; timeoutMs: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv },
): Promise<ProcessResult> {
  return new Promise((resolve) => {
    let timedOut = false;
    let cancelled = false;
    let stdout = "";
    let stderr = "";
    let settled = false;
    const proc = spawn(command, args, {
      cwd: options.cwd,
      shell: false,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
      env: options.env ?? process.env,
    });

    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", cancel);
      resolve({ code, stdout, stderr, timedOut, cancelled });
    };
    const cancel = () => {
      cancelled = true;
      terminateProcessTree(proc);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      terminateProcessTree(proc);
    }, Math.max(1, options.timeoutMs));

    proc.stdout?.on("data", (chunk) => { stdout += chunk.toString(); });
    proc.stderr?.on("data", (chunk) => { stderr += chunk.toString(); });
    proc.on("error", (error) => {
      stderr += `${error instanceof Error ? error.message : String(error)}\n`;
      finish(127);
    });
    proc.on("close", (code) => finish(timedOut ? 124 : cancelled ? 130 : (code ?? 1)));

    if (options.signal?.aborted) cancel();
    else options.signal?.addEventListener("abort", cancel, { once: true });
  });
}

function explicitProviderExtension(model: string | undefined): string | undefined {
  if (!model) return undefined;
  const provider = model.split("/", 1)[0];
  const candidates: Record<string, string> = {
    "claude-agent-sdk": path.join(getAgentDir(), "npm", "node_modules", "claude-agent-sdk-pi", "index.ts"),
    "claude-bridge": path.join(getAgentDir(), "npm", "node_modules", "pi-claude-bridge", "src", "index.ts"),
  };
  const candidate = candidates[provider];
  return candidate && fs.existsSync(candidate) ? candidate : undefined;
}

function piInvocation(args: string[]): { command: string; args: string[] } {
  const currentScript = process.argv[1];
  const isBunVirtualScript = currentScript?.startsWith("/$bunfs/root/");
  if (currentScript && !isBunVirtualScript && fs.existsSync(currentScript)) {
    return { command: process.execPath, args: [currentScript, ...args] };
  }
  const execName = path.basename(process.execPath).toLowerCase();
  return /^(node|bun)(\.exe)?$/.test(execName) ? { command: "pi", args } : { command: process.execPath, args };
}

function finalAssistantText(message: unknown): string | undefined {
  if (!message || typeof message !== "object") return undefined;
  const candidate = message as { role?: string; content?: Array<{ type?: string; text?: string }> };
  if (candidate.role !== "assistant" || !Array.isArray(candidate.content)) return undefined;
  const texts = candidate.content.filter((part) => part.type === "text" && typeof part.text === "string").map((part) => part.text as string);
  return texts.length > 0 ? texts.join("\n") : undefined;
}

export async function runRoutedAgent(options: RunAgentOptions): Promise<RoutedAgentResult> {
  const tools = options.toolsOverride ? [...options.toolsOverride] : [...(options.agent.tools ?? [])];
  assertToolSubset(options.agent.name, tools, options.agent.tools, "workflow tool override");
  if (tools.length === 0) throw new Error(`agent ${options.agent.name} resolved to an empty tool set`);

  const model = options.modelOverride ?? options.agent.model;
  const thinking = options.thinkingOverride ?? options.agent.thinking;
  const args = ["--mode", "json", "-p", "--no-session", "--no-skills", "--no-extensions", "--no-context-files"];
  const providerExtension = explicitProviderExtension(model);
  if (providerExtension) args.push("--extension", providerExtension);
  if (model) args.push("--model", model);
  if (thinking) args.push("--thinking", thinking);
  args.push("--tools", tools.join(","));

  const promptDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "kor-pi-prompt-"));
  const promptPath = path.join(promptDir, `${options.agent.name.replace(/[^a-z0-9.-]/gi, "_")}.md`);
  const systemPrompt = options.systemPromptOverride ?? options.agent.systemPrompt;
  if (systemPrompt.trim()) {
    await fs.promises.writeFile(promptPath, systemPrompt, { encoding: "utf8", mode: 0o600 });
    args.push("--append-system-prompt", promptPath);
  }
  args.push(`Task: ${options.task}`);

  const startedAt = Date.now();
  const invocation = piInvocation(args);
  let finalText = "";
  let stopReason: string | undefined;
  let errorMessage: string | undefined;
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 };
  let buffered = "";

  try {
    const processResult = await new Promise<ProcessResult>((resolve) => {
      let timedOut = false;
      let cancelled = false;
      let stderr = "";
      let settled = false;
      const proc = spawn(invocation.command, invocation.args, {
        cwd: options.cwd,
        shell: false,
        detached: process.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, PI_OFFLINE: "1" },
      });
      const parseLine = (line: string) => {
        if (!line.trim()) return;
        let event: any;
        try { event = JSON.parse(line); } catch { return; }
        if (event.type !== "message_end" || !event.message) return;
        const text = finalAssistantText(event.message);
        if (text !== undefined) finalText = text;
        if (event.message.role === "assistant") {
          usage.turns += 1;
          usage.input += event.message.usage?.input ?? 0;
          usage.output += event.message.usage?.output ?? 0;
          usage.cacheRead += event.message.usage?.cacheRead ?? 0;
          usage.cacheWrite += event.message.usage?.cacheWrite ?? 0;
          usage.cost += event.message.usage?.cost?.total ?? 0;
          stopReason = event.message.stopReason ?? stopReason;
          errorMessage = event.message.errorMessage ?? errorMessage;
        }
      };
      const cancel = () => { cancelled = true; terminateProcessTree(proc); };
      const timer = setTimeout(() => { timedOut = true; terminateProcessTree(proc); }, Math.max(1, options.timeoutSeconds) * 1000);
      const finish = (code: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        options.signal?.removeEventListener("abort", cancel);
        if (buffered.trim()) parseLine(buffered);
        resolve({ code: timedOut ? 124 : cancelled ? 130 : code, stdout: "", stderr, timedOut, cancelled });
      };
      proc.stdout?.on("data", (chunk) => {
        buffered += chunk.toString();
        const lines = buffered.split("\n");
        buffered = lines.pop() ?? "";
        for (const line of lines) parseLine(line);
      });
      proc.stderr?.on("data", (chunk) => { stderr += chunk.toString(); });
      proc.on("error", (error) => { stderr += `${error instanceof Error ? error.message : String(error)}\n`; finish(127); });
      proc.on("close", (code) => finish(code ?? 1));
      if (options.signal?.aborted) cancel();
      else options.signal?.addEventListener("abort", cancel, { once: true });
    });

    return {
      agent: options.agent.name,
      model,
      thinking,
      tools,
      exitCode: processResult.code,
      text: finalText,
      stderr: processResult.stderr,
      stopReason,
      errorMessage,
      timedOut: processResult.timedOut,
      cancelled: processResult.cancelled,
      durationMs: Date.now() - startedAt,
      usage,
    };
  } finally {
    await fs.promises.rm(promptDir, { recursive: true, force: true });
  }
}

export async function mapWithConcurrencyLimit<TIn, TOut>(
  items: TIn[],
  concurrency: number,
  worker: (item: TIn, index: number) => Promise<TOut>,
): Promise<TOut[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(Math.floor(concurrency), items.length));
  const results = new Array<TOut>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (true) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
}

export function agentRunSucceeded(result: RoutedAgentResult): boolean {
  return result.exitCode === 0 && result.stopReason !== "error" && result.stopReason !== "aborted" && result.text.trim().length > 0;
}

export function agentRunError(result: RoutedAgentResult): string {
  return result.errorMessage || result.stderr.trim() || (result.timedOut ? "timed out" : result.cancelled ? "cancelled" : `exit ${result.exitCode}`);
}

export function parseJsonObject(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*\n([\s\S]*?)```/i)?.[1]?.trim();
  const candidates = [trimmed, fenced].filter((candidate): candidate is string => Boolean(candidate));
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
    } catch {
      // Try the next representation.
    }
  }
  throw new Error("agent did not return a valid JSON object");
}

export function startWorkflowCancellation(ctx: { ui: any }, command: string): WorkflowCancellation {
  const controller = new AbortController();
  const abort = () => {
    if (controller.signal.aborted) return;
    controller.abort();
    try {
      ctx.ui.setStatus("kor-workflow", `${command}: stopping…`);
      ctx.ui.notify(`kor-pi: stopping /${command} — escape pressed`, "warning");
    } catch {
      // UI is best-effort; process cancellation is not.
    }
  };
  let unsubscribe = () => {};
  try {
    unsubscribe = ctx.ui.onTerminalInput?.((data: string) => {
      if (data === "\u001b") { abort(); return { consume: true }; }
      return undefined;
    }) ?? (() => {});
  } catch {
    // Headless modes have no terminal tap. Session shutdown still calls abort.
  }
  return { signal: controller.signal, abort, release: unsubscribe };
}

export function normalizeVerdict(value: unknown): ReviewVerdict {
  const normalized = String(value ?? "").trim().toUpperCase().replace(/[_-]+/g, " ");
  if (normalized === "PASS" || normalized === "PASS WITH NOTES" || normalized === "FAIL") return normalized;
  throw new Error(`invalid review verdict: ${String(value)}`);
}

export function parseReviewContract(text: string): ReviewContract {
  const raw = parseJsonObject(text);
  const allowed = new Set(["verdict", "findings", "evidence", "requiredFixes", "residualRisk"]);
  const unknown = Object.keys(raw).filter((key) => !allowed.has(key));
  if (unknown.length > 0) throw new Error(`review contract has unknown field(s): ${unknown.join(", ")}`);
  for (const field of allowed) if (!(field in raw)) throw new Error(`review contract is missing required field '${field}'`);

  const verdict = normalizeVerdict(raw.verdict);
  if (!Array.isArray(raw.findings) || !Array.isArray(raw.evidence) || !Array.isArray(raw.requiredFixes)) {
    throw new Error("review findings, evidence, and requiredFixes must be arrays");
  }
  const findings: ReviewFinding[] = raw.findings.map((finding, index) => {
    if (!finding || typeof finding !== "object" || Array.isArray(finding)) throw new Error(`finding ${index + 1} must be an object`);
    const item = finding as Record<string, unknown>;
    const findingAllowed = new Set(["severity", "summary", "evidence", "requiredFix"]);
    const findingUnknown = Object.keys(item).filter((key) => !findingAllowed.has(key));
    if (findingUnknown.length > 0) throw new Error(`finding ${index + 1} has unknown field(s): ${findingUnknown.join(", ")}`);
    const severity = String(item.severity ?? "").toUpperCase();
    if (!new Set(["BLOCKER", "HIGH", "MEDIUM", "LOW"]).has(severity)) throw new Error(`finding ${index + 1} has invalid severity`);
    for (const field of ["summary", "evidence", "requiredFix"]) {
      if (typeof item[field] !== "string" || !String(item[field]).trim()) throw new Error(`finding ${index + 1} needs non-empty ${field}`);
    }
    return { severity: severity as ReviewFinding["severity"], summary: item.summary as string, evidence: item.evidence as string, requiredFix: item.requiredFix as string };
  });
  const strictStrings = (value: unknown, field: string): string[] => {
    if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !item.trim())) throw new Error(`${field} must contain only non-empty strings`);
    return value as string[];
  };
  const evidence = strictStrings(raw.evidence, "evidence");
  const requiredFixes = strictStrings(raw.requiredFixes, "requiredFixes");
  if (typeof raw.residualRisk !== "string" || !raw.residualRisk.trim()) throw new Error("residualRisk must be a non-empty string");
  if (evidence.length === 0) throw new Error("review contract must include observed evidence");
  const severe = findings.some((finding) => finding.severity === "BLOCKER" || finding.severity === "HIGH");
  if (verdict !== "FAIL" && severe) throw new Error("BLOCKER/HIGH findings require verdict FAIL");
  if (verdict !== "FAIL" && requiredFixes.length > 0) throw new Error("a passing verdict cannot contain unresolved required fixes");
  if (verdict === "PASS" && findings.length > 0) throw new Error("PASS with findings must be PASS WITH NOTES");
  return { verdict, findings, evidence, requiredFixes, residualRisk: raw.residualRisk };
}

export function reviewPassed(review: ReviewContract): boolean {
  return ACCEPTED_REVIEW_VERDICTS.includes(review.verdict as AcceptedReviewVerdict);
}

export function extractGateScript(text: string): string {
  let script: string | undefined;
  try {
    const parsed = parseJsonObject(text);
    if (typeof parsed.gate === "string") script = parsed.gate;
  } catch {
    // Legacy/fallback validators may still use a Python fence.
  }
  script ??= text.match(/```(?:python|py|uv)?\s*\n([\s\S]*?)```/i)?.[1];
  if (!script?.trim()) throw new Error("validator did not return a gate script");
  let normalized = script.trim();
  if (!normalized.includes("# /// script")) {
    normalized = `# /// script\n# requires-python = \">=3.11\"\n# dependencies = []\n# ///\n${normalized}`;
  }
  return `${normalized}\n`;
}

export function sha256(body: string | Buffer): string {
  return createHash("sha256").update(body).digest("hex");
}

export async function sealArtifact(filePath: string): Promise<string> {
  const body = await fs.promises.readFile(filePath);
  const digest = sha256(body);
  await fs.promises.chmod(filePath, 0o400);
  return digest;
}

export async function verifyArtifactIntegrity(filePath: string, expectedSha256: string): Promise<Buffer> {
  const body = await fs.promises.readFile(filePath);
  const actual = sha256(body);
  if (actual !== expectedSha256) throw new Error(`immutable artifact integrity failure: ${filePath} expected ${expectedSha256}, got ${actual}`);
  return body;
}

export function gateHarnessError(result: ProcessResult): string | undefined {
  if (result.cancelled || result.code === 130) return "gate execution cancelled";
  if (result.timedOut || result.code === 124) return "gate harness timed out";
  if (result.code === 127 || /(?:spawn error|spawn .*ENOENT)/i.test(result.stderr)) return `gate harness could not execute uv: ${result.stderr.trim() || `exit ${result.code}`}`;
  return undefined;
}

export async function runUvGate(
  scriptPath: string,
  cwd: string,
  signal?: AbortSignal,
  expectedSha256?: string,
): Promise<ProcessResult> {
  if (!expectedSha256) return runProcess("uv", ["run", scriptPath], { cwd, timeoutMs: 120_000, signal });
  const authoritative = await verifyArtifactIntegrity(scriptPath, expectedSha256);
  const snapshot = path.join(path.dirname(scriptPath), `.gate-exec-${randomUUID()}.py`);
  await fs.promises.writeFile(snapshot, authoritative, { mode: 0o400, flag: "wx" });
  try {
    const result = await runProcess("uv", ["run", snapshot], { cwd, timeoutMs: 120_000, signal });
    await verifyArtifactIntegrity(scriptPath, expectedSha256);
    return result;
  } finally {
    await fs.promises.chmod(snapshot, 0o600).catch(() => {});
    await fs.promises.rm(snapshot, { force: true }).catch(() => {});
  }
}
