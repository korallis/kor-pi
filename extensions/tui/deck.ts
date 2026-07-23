import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import { fitLines, formatTokens, layoutTier, STATUS_GLYPHS, TwoCol } from "./layout.ts";
import {
  eventLineLog,
  getMissionUiMode,
  missionEvents,
  setMissionUiMode,
  type KorEvent,
  type UiMode,
  type UsageView,
} from "./events.ts";
import { installMissionFooter } from "./footer.ts";
import { registerMissionPanels } from "./panels.ts";

export type LaneStatus = "queued" | "starting" | "thinking" | "tool" | "responding" | "completed" | "failed" | "timed_out" | "cancelled" | "retrying";

export interface DeckLane {
  callId: string;
  stage: string;
  lane: string;
  role: string;
  model: string;
  thinking: string;
  attempt: number;
  status: LaneStatus;
  preview: string;
  tool: string;
  startedAt: number;
  updatedAt: number;
  durationMs: number;
  exitCode?: number;
  usage: UsageView;
}

export interface DeckStage { name: string; status: "queued" | "running" | "passed" | "failed"; role?: string; }
export interface DeckGate { digest?: string; baseline?: "RED" | "GREEN"; final?: "RED" | "GREEN"; round?: number; }
export interface DeckEnvelope { verdict: string; blocker: number; high: number; medium: number; low: number; requiredFixes: number; }
export interface DeckRun {
  id: string;
  workflow: string;
  profile: string;
  architect: string;
  builder: string;
  artifactsDir: string;
  status: "running" | "passed" | "failed" | "cancelled";
  ok: boolean;
  startedAt: number;
  updatedAt: number;
  finishedAt?: number;
  currentStage: string;
  stages: Map<string, DeckStage>;
  lanes: Map<string, DeckLane>;
  budgetUsed: number;
  budgetMax: number;
  maxParallel: number;
  usage: UsageView;
  gate: DeckGate;
  envelopes: DeckEnvelope[];
  correctionRound: number;
}
export interface DeckSnapshot { activeRun?: DeckRun; lastRun?: DeckRun; version: number; }

const EMPTY_USAGE = (): UsageView => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 });
const zeroSnapshot = (): DeckSnapshot => ({ version: 0 });

function numericTime(value: string): number { const parsed = Date.parse(value); return Number.isFinite(parsed) ? parsed : Date.now(); }
function addUsage(target: UsageView, usage: UsageView): void {
  target.input += usage.input; target.output += usage.output; target.cacheRead += usage.cacheRead;
  target.cacheWrite += usage.cacheWrite; target.cost += usage.cost; target.turns += usage.turns;
}

/** Pure reducer: the Deck is a view over typed kernel truth. */
export function applyDeckEvent(snapshot: DeckSnapshot, event: KorEvent): DeckSnapshot {
  const next = { ...snapshot, version: snapshot.version + 1 };
  if (event.kind === "run-start") {
    const p = event.payload;
    next.activeRun = {
      id: event.runId, workflow: event.workflow, profile: p.profile, architect: p.architect, builder: p.builder,
      artifactsDir: p.artifactsDir, status: "running", ok: false, startedAt: numericTime(event.timestamp), updatedAt: numericTime(event.timestamp),
      currentStage: "starting", stages: new Map(), lanes: new Map(), budgetUsed: 0, budgetMax: p.maxCalls,
      maxParallel: p.maxParallel, usage: EMPTY_USAGE(), gate: {}, envelopes: [], correctionRound: 0,
    };
    return next;
  }
  const run = next.activeRun;
  if (!run || run.id !== event.runId) return next;
  run.updatedAt = numericTime(event.timestamp);
  const p = event.payload as any;
  switch (event.kind) {
    case "stage-start":
      run.currentStage = p.stage; run.stages.set(p.stage, { name: p.stage, role: p.role, status: "running" }); break;
    case "stage-done": {
      const stage = run.stages.get(p.stage) ?? { name: p.stage, status: "running" as const };
      run.stages.set(p.stage, { ...stage, status: p.ok ? "passed" : "failed" }); break;
    }
    case "lane-spawn":
      run.lanes.set(p.callId, {
        callId: p.callId, stage: p.stage, lane: p.lane, role: p.role, model: p.model, thinking: p.thinking,
        attempt: p.attempt, status: "starting", preview: "waiting for first event", tool: "", startedAt: run.updatedAt,
        updatedAt: run.updatedAt, durationMs: 0, usage: EMPTY_USAGE(),
      }); break;
    case "lane-stream": {
      const lane = run.lanes.get(p.callId); if (!lane) break;
      lane.status = p.state === "thinking" ? "thinking" : p.state === "responding" ? "responding" : lane.status;
      lane.preview = p.preview || lane.preview; lane.updatedAt = run.updatedAt; break;
    }
    case "lane-tool": {
      const lane = run.lanes.get(p.callId); if (!lane) break;
      lane.status = p.phase === "end" ? "responding" : "tool"; lane.tool = p.label; lane.updatedAt = run.updatedAt; break;
    }
    case "lane-retry": {
      const lane = run.lanes.get(p.callId); if (lane) { lane.status = "retrying"; lane.attempt = p.attempt; } break;
    }
    case "lane-done": {
      const lane = run.lanes.get(p.callId); if (!lane) break;
      lane.status = p.cancelled ? "cancelled" : p.timedOut ? "timed_out" : p.exitCode === 0 ? "completed" : "failed";
      lane.exitCode = p.exitCode; lane.durationMs = p.durationMs; lane.usage = p.usage; lane.updatedAt = run.updatedAt;
      addUsage(run.usage, p.usage); break;
    }
    case "reduce-start": run.currentStage = `${p.stage}-reduce`; break;
    case "reduce-done": break;
    case "gate-sealed": run.gate.digest = p.digest; break;
    case "gate-run":
      run.gate.round = p.round; if (p.phase === "baseline") run.gate.baseline = p.color; else run.gate.final = p.color; break;
    case "envelope": run.envelopes.push({ verdict: p.verdict, blocker: p.blocker, high: p.high, medium: p.medium, low: p.low, requiredFixes: p.requiredFixes }); break;
    case "writer-round": run.correctionRound = p.corrections; run.currentStage = p.stage; break;
    case "budget": run.budgetUsed = p.used; run.budgetMax = p.max; break;
    case "run-cancelled":
      run.status = "cancelled"; run.finishedAt = run.updatedAt; run.artifactsDir = p.artifactsDir || run.artifactsDir; next.lastRun = run; next.activeRun = undefined; break;
    case "run-done":
      run.ok = p.ok; run.status = p.ok ? "passed" : "failed"; run.finishedAt = run.updatedAt; run.artifactsDir = p.artifactsDir || run.artifactsDir;
      // The authoritative finalized usage replaces incremental display totals.
      run.usage = p.usage; next.lastRun = run; next.activeRun = undefined; break;
    default: break;
  }
  return next;
}

function stateGlyph(status: LaneStatus): string {
  if (status === "starting") return STATUS_GLYPHS.starting;
  if (status === "thinking") return STATUS_GLYPHS.thinking;
  if (status === "tool" || status === "responding") return STATUS_GLYPHS.tool;
  if (status === "completed") return STATUS_GLYPHS.passed;
  if (status === "retrying") return STATUS_GLYPHS.retry;
  if (status === "cancelled") return STATUS_GLYPHS.cancelled;
  if (status === "failed" || status === "timed_out") return STATUS_GLYPHS.failed;
  return STATUS_GLYPHS.queued;
}

function stageGlyph(status: DeckStage["status"]): string {
  return status === "passed" ? STATUS_GLYPHS.passed : status === "failed" ? STATUS_GLYPHS.failed : status === "running" ? STATUS_GLYPHS.running : STATUS_GLYPHS.queued;
}

export class MissionDeck implements Component {
  private snapshot: DeckSnapshot = zeroSnapshot();
  private mode: UiMode = getMissionUiMode();
  private focused = 0;
  private theme: any;
  constructor(theme: any) { this.theme = theme; }

  setSnapshot(snapshot: DeckSnapshot): void { this.snapshot = snapshot; }
  setMode(mode: UiMode): void { this.mode = mode; }
  cycleFocus(): void {
    const count = this.snapshot.activeRun?.lanes.size ?? 0;
    if (count) this.focused = (this.focused + 1) % count;
  }
  invalidate(): void { /* state and theme are read on every render; no stale ANSI cache */ }

  private laneLines(lane: DeckLane, width: number, detailed: boolean): string[] {
    const age = Math.max(0, Math.floor((Date.now() - lane.updatedAt) / 1000));
    const stale = age >= 10 && !["completed", "failed", "timed_out", "cancelled"].includes(lane.status) ? ` · no event for ${age}s` : "";
    const color = ["failed", "timed_out"].includes(lane.status) ? "error" : lane.status === "completed" ? "success" : lane.status === "retrying" ? "warning" : "accent";
    const header = this.theme.fg(color, `${stateGlyph(lane.status)} ${lane.role.toUpperCase()} · ${lane.lane}`) + this.theme.fg("muted", ` · ${lane.status}${stale}`);
    if (!detailed) return fitLines([`${header} · ${lane.model}`], width);
    const usage = `${lane.usage.turns}t · ${formatTokens(lane.usage.input + lane.usage.output)} tok · $${lane.usage.cost.toFixed(4)}`;
    return fitLines([
      header,
      this.theme.fg("muted", `${lane.model}:${lane.thinking} · attempt ${lane.attempt} · ${usage}`),
      lane.tool ? this.theme.fg("toolOutput", `${STATUS_GLYPHS.tool} ${lane.tool}`) : this.theme.fg("dim", lane.preview || "waiting for first event"),
      lane.tool && lane.preview ? this.theme.fg("dim", lane.preview) : "",
    ].filter(Boolean), width);
  }

  render(width: number): string[] {
    if (this.mode === "off") return [];
    const run = this.snapshot.activeRun;
    if (!run) return [];
    const tier = layoutTier(width);
    const elapsed = Math.max(0, Math.floor((Date.now() - run.startedAt) / 1000));
    const header = this.theme.fg("customMessageLabel", this.theme.bold(`KOR MISSION DECK · /${run.workflow}`)) +
      this.theme.fg("dim", ` · ${run.profile} · ${run.currentStage} · ${elapsed}s · $${run.usage.cost.toFixed(4)}`);
    const stages = [...run.stages.values()];
    const rail = stages.length
      ? stages.map((stage) => `${stage.name} ${stageGlyph(stage.status)}`).join(" ▸ ")
      : `starting ${STATUS_GLYPHS.starting}`;
    const gate = run.gate.digest ? ` · ${STATUS_GLYPHS.gate}#${run.gate.digest.slice(0, 8)} ${run.gate.baseline ?? ""}/${run.gate.final ?? ""}` : "";
    const budget = ` · calls ${run.budgetUsed}/${run.budgetMax}`;
    const lines = [header, this.theme.fg("accent", rail) + this.theme.fg("muted", `${gate}${budget}`)];
    if (this.mode === "compact") return fitLines(lines, width);

    const lanes = [...run.lanes.values()];
    if (!lanes.length) return fitLines([...lines, this.theme.fg("muted", `${STATUS_GLYPHS.starting} resolving profile and artifacts…`)], width);
    const active = lanes.filter((lane) => !["completed", "failed", "timed_out", "cancelled"].includes(lane.status));
    const detailSet = new Set((active.length ? active : lanes.slice(-1)).map((lane) => lane.callId));

    if (tier === "wide") {
      for (let index = 0; index < lanes.length; index += 2) {
        const left = lanes[index]; const right = lanes[index + 1];
        if (!right) { lines.push(...this.laneLines(left, width, detailSet.has(left.callId))); continue; }
        const columns = new TwoCol((columnWidth) => ({
          left: this.laneLines(left, columnWidth, detailSet.has(left.callId)),
          right: this.laneLines(right, columnWidth, detailSet.has(right.callId)),
        }), this.theme.fg("dim", " │ "));
        lines.push(...columns.render(width));
      }
    } else if (tier === "standard") {
      const selected = active[this.focused % Math.max(1, active.length)] ?? lanes[this.focused % lanes.length];
      lines.push(...this.laneLines(selected, width, true));
      for (const lane of lanes) if (lane.callId !== selected.callId) lines.push(...this.laneLines(lane, width, false));
    } else if (tier === "stacked") {
      for (const lane of lanes) lines.push(...this.laneLines(lane, width, detailSet.has(lane.callId)));
    } else {
      const lane = active[0] ?? lanes[lanes.length - 1];
      lines.push(...this.laneLines(lane, width, false));
    }
    if (run.envelopes.length) {
      const last = run.envelopes[run.envelopes.length - 1];
      lines.push(this.theme.fg("muted", `Envelope ${last.verdict} · BLOCKER ${last.blocker} · HIGH ${last.high} · fixes ${last.requiredFixes}`));
    }
    return fitLines(lines, width);
  }
}

/** Default-on Mission Deck registration, including full|compact|off and line logs. */
export function registerMissionDeck(pi: ExtensionAPI): void {
  registerMissionPanels(pi);
  let snapshot: DeckSnapshot = zeroSnapshot();
  let component: MissionDeck | undefined;
  let requestRender = () => {};
  let sessionCleanup = () => {};

  pi.registerCommand("kor-ui", {
    description: "Set Mission Deck mode: /kor-ui full|compact|off",
    handler: async (raw, ctx) => {
      const value = raw.trim().toLowerCase();
      if (value && !["full", "compact", "off"].includes(value)) { ctx.ui.notify("Usage: /kor-ui full|compact|off", "error"); return; }
      if (value) setMissionUiMode(value as UiMode);
      component?.setMode(getMissionUiMode()); requestRender();
      ctx.ui.notify(`KOR Mission Deck mode=${getMissionUiMode()}`, "info");
    },
  });

  pi.on("session_start", (_event, ctx) => {
    sessionCleanup();
    const disposers: Array<() => void> = [];
    if (ctx.mode !== "tui") {
      // Non-TTY text mode degrades to line logs on stderr; JSON/RPC streams stay untouched.
      if ((ctx as any).mode === "text") disposers.push(missionEvents.subscribe((event) => process.stderr.write(`${eventLineLog(event)}\n`)));
      sessionCleanup = () => disposers.splice(0).forEach((dispose) => dispose());
      return;
    }

    ctx.ui.setWidget("kor-mission-deck", (tui, theme) => {
      component = new MissionDeck(theme); component.setSnapshot(snapshot); component.setMode(getMissionUiMode());
      let throttle: NodeJS.Timeout | undefined;
      let elapsed: NodeJS.Timeout | undefined;
      const renderNow = () => { component?.setSnapshot(snapshot); component?.invalidate(); tui.requestRender(); };
      requestRender = () => {
        if (throttle) return;
        throttle = setTimeout(() => { throttle = undefined; renderNow(); }, 250);
      };
      const updateElapsed = () => {
        if (snapshot.activeRun && !elapsed) elapsed = setInterval(renderNow, 1_000);
        if (!snapshot.activeRun && elapsed) { clearInterval(elapsed); elapsed = undefined; }
      };
      disposers.push(missionEvents.subscribe((event) => { snapshot = applyDeckEvent(snapshot, event); updateElapsed(); requestRender(); if (getMissionUiMode() === "off") ctx.ui.notify(eventLineLog(event), event.kind === "run-done" && !event.payload.ok ? "error" : "info"); }));
      disposers.push(() => { if (throttle) clearTimeout(throttle); if (elapsed) clearInterval(elapsed); throttle = undefined; elapsed = undefined; });
      return component;
    }, { placement: "aboveEditor" });

    disposers.push(installMissionFooter(ctx as any, () => snapshot, requestRender));
    disposers.push(ctx.ui.onTerminalInput?.((data: string) => {
      if (data === "\t") { component?.cycleFocus(); requestRender(); return { consume: true }; }
      // Escape cancellation remains owned by the command's single AbortController.
      return undefined;
    }) ?? (() => {}));
    sessionCleanup = () => {
      for (const dispose of disposers.splice(0).reverse()) { try { dispose(); } catch { /* fault isolation */ } }
      ctx.ui.setWidget("kor-mission-deck", undefined); component = undefined; requestRender = () => {};
    };
  });

  pi.on("session_shutdown", () => sessionCleanup());
}
