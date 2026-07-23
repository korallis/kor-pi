export const KOR_EVENT_KINDS = [
  "run-start", "stage-start", "lane-spawn", "lane-stream", "lane-tool",
  "lane-done", "lane-retry", "reduce-start", "reduce-done", "gate-sealed",
  "gate-run", "envelope", "writer-round", "budget", "stage-done",
  "run-cancelled", "run-done",
] as const;

export type KorEventKind = (typeof KOR_EVENT_KINDS)[number];
export type UiMode = "full" | "compact" | "off";

interface EventBase<K extends KorEventKind, P extends Record<string, unknown>> {
  kind: K;
  runId: string;
  workflow: string;
  timestamp: string;
  sequence: number;
  payload: P;
}

export type KorEvent =
  | EventBase<"run-start", { profile: string; architect: string; builder: string; maxCalls: number; maxParallel: number; artifactsDir: string }>
  | EventBase<"stage-start", { stage: string; role?: string; topology?: string }>
  | EventBase<"lane-spawn", { callId: string; stage: string; lane: string; role: string; model: string; thinking: string; tools: string[]; attempt: number }>
  | EventBase<"lane-stream", { callId: string; state: "starting" | "thinking" | "responding" | "settled"; preview: string }>
  | EventBase<"lane-tool", { callId: string; phase: "start" | "update" | "end"; label: string }>
  | EventBase<"lane-done", { callId: string; exitCode: number; durationMs: number; usage: UsageView; timedOut: boolean; cancelled: boolean; stopReason?: string }>
  | EventBase<"lane-retry", { callId: string; stage: string; attempt: number }>
  | EventBase<"reduce-start", { stage: string; role: string }>
  | EventBase<"reduce-done", { stage: string; callId: string; ok: boolean }>
  | EventBase<"gate-sealed", { stage: string; digest: string }>
  | EventBase<"gate-run", { round: number; phase: "baseline" | "final" | "post-documentation"; color: "RED" | "GREEN"; exitCode: number; digest?: string }>
  | EventBase<"envelope", { stage: string; verdict: string; blocker: number; high: number; medium: number; low: number; requiredFixes: number }>
  | EventBase<"writer-round", { round: number; corrections: number; stage: string }>
  | EventBase<"budget", { used: number; max: number }>
  | EventBase<"stage-done", { stage: string; ok: boolean }>
  | EventBase<"run-cancelled", { reason: string; artifactsDir: string }>
  | EventBase<"run-done", { ok: boolean; partial: boolean; artifactsDir: string; usage: UsageView; calls: number }>
;

export interface UsageView {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  turns: number;
}

export type KorEventListener = (event: KorEvent) => void;

/** Synchronous and fault-isolated: execution never awaits a renderer. */
export class MissionEventBus {
  private readonly listeners = new Set<KorEventListener>();

  publish(event: KorEvent): void {
    for (const listener of [...this.listeners]) {
      try { listener(event); } catch (error) {
        // UI subscribers are best-effort. Keep the kernel alive and make the fault visible.
        process.stderr.write(`[kor-pi deck subscriber fault] ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
  }

  subscribe(listener: KorEventListener): () => void {
    this.listeners.add(listener);
    let disposed = false;
    return () => { if (!disposed) { disposed = true; this.listeners.delete(listener); } };
  }

  listenerCount(): number { return this.listeners.size; }
}

export const missionEvents = new MissionEventBus();

let currentUiMode: UiMode = "full";
export function setMissionUiMode(mode: UiMode): void { currentUiMode = mode; }
export function getMissionUiMode(): UiMode { return currentUiMode; }

const SECRET_PATTERNS: RegExp[] = [
  /\b(authorization)\s*[:=]\s*(?:bearer\s+)?[^\s,;]+/gi,
  /\b(cookie|set-cookie)\s*[:=]\s*[^\r\n]+/gi,
  /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)\s*[:=]\s*[^\s,;]+/gi,
  /\b[A-Z][A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|API_KEY)\s*=\s*[^\s]+/g,
  /\b(?:sk|ghp|github_pat|xox[baprs])[-_][A-Za-z0-9_-]{12,}\b/g,
];

/** Redact before a preview crosses the kernel-to-view boundary. */
export function redactPreview(value: unknown, max = 240): string {
  let text = String(value ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ");
  for (const pattern of SECRET_PATTERNS) text = text.replace(pattern, (match) => `${match.split(/[:=]/, 1)[0]}=[REDACTED]`);
  text = text.replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}

export function eventLineLog(event: KorEvent): string {
  const p = event.payload as Record<string, unknown>;
  const subject = p.stage ?? p.role ?? p.callId ?? "run";
  const status = p.verdict ?? p.color ?? p.exitCode ?? p.state ?? "";
  return `[KOR ${event.workflow}] ${event.kind} ${String(subject)}${status === "" ? "" : ` ${String(status)}`}`;
}
