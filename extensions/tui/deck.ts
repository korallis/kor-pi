import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import type { Component } from "@earendil-works/pi-tui";
import {
  displayModelName,
  FAMILY_COLORS,
  familyFromModel,
  fitLines,
  formatDuration,
  formatTokens,
  layoutTier,
  STATUS_GLYPHS,
  timelineRow,
  TwoCol,
} from "./layout.ts";
import {
  eventLineLog,
  getMissionUiMode,
  missionEvents,
  setMissionUiMode,
  type ActivityTrailView,
  type FusionSummaryView,
  type KorEvent,
  type UiMode,
  type UsageView,
} from "./events.ts";
import { installMissionFooter } from "./footer.ts";
import { registerMissionPanels } from "./panels.ts";
import { activityPhrase } from "../kernel/intelligence.ts";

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
  trail: ActivityTrailView[];
  phrase: string;
  previewLines: string[];
  startedAt: number;
  updatedAt: number;
  durationMs: number;
  exitCode?: number;
  usage: UsageView;
}

export interface DeckStage {
  name: string;
  status: "queued" | "running" | "passed" | "failed";
  role?: string;
  durationMs?: number;
  cost?: number;
  note?: string;
}
export interface DeckGate { digest?: string; baseline?: "RED" | "GREEN"; final?: "RED" | "GREEN"; round?: number; }
export interface DeckEnvelope {
  verdict: string;
  blocker: number;
  high: number;
  medium: number;
  low: number;
  requiredFixes: number;
  laneVerdicts?: { architect: string; builder: string };
}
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
  fusionReceipts: string[];
  needsAttention: boolean;
  terminalTitle?: string;
}
export interface DeckSnapshot { activeRun?: DeckRun; lastRun?: DeckRun; version: number; overlayOpen?: boolean; overlayCallId?: string; }

const EMPTY_USAGE = (): UsageView => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 0 });
const zeroSnapshot = (): DeckSnapshot => ({ version: 0 });

function numericTime(value: string): number { const parsed = Date.parse(value); return Number.isFinite(parsed) ? parsed : Date.now(); }
function addUsage(target: UsageView, usage: UsageView): void {
  target.input += usage.input; target.output += usage.output; target.cacheRead += usage.cacheRead;
  target.cacheWrite += usage.cacheWrite; target.cost += usage.cost; target.turns += usage.turns;
}

function attentionRank(lane: DeckLane, now: number): number {
  if (lane.status === "failed" || lane.status === "timed_out") return 0;
  if (lane.status === "retrying") return 1;
  const age = Math.floor((now - lane.updatedAt) / 1000);
  if (age >= 10 && !["completed", "failed", "timed_out", "cancelled"].includes(lane.status)) return 2;
  if (!["completed", "failed", "timed_out", "cancelled"].includes(lane.status)) return 3;
  return 4;
}

function orderedLanes(lanes: DeckLane[], now: number): DeckLane[] {
  return [...lanes].sort((left, right) => attentionRank(left, now) - attentionRank(right, now) || left.startedAt - right.startedAt);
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
      fusionReceipts: [], needsAttention: false, terminalTitle: `kor ● /${event.workflow}`,
    };
    return next;
  }
  const run = next.activeRun;
  if (!run || run.id !== event.runId) return next;
  run.updatedAt = numericTime(event.timestamp);
  switch (event.kind) {
    case "stage-start":
      run.currentStage = event.payload.stage;
      run.stages.set(event.payload.stage, { name: event.payload.stage, role: event.payload.role, status: "running" });
      run.terminalTitle = `kor ● ${event.payload.stage}`;
      break;
    case "stage-done": {
      const stage = run.stages.get(event.payload.stage) ?? { name: event.payload.stage, status: "running" as const };
      run.stages.set(event.payload.stage, {
        ...stage,
        status: event.payload.ok ? "passed" : "failed",
        durationMs: event.payload.durationMs,
        cost: event.payload.cost,
      });
      break;
    }
    case "lane-spawn":
      run.lanes.set(event.payload.callId, {
        callId: event.payload.callId, stage: event.payload.stage, lane: event.payload.lane, role: event.payload.role,
        model: event.payload.model, thinking: event.payload.thinking, attempt: event.payload.attempt, status: "starting",
        preview: "waiting for first event", tool: "", trail: [],
        phrase: event.payload.activityPhrase ?? activityPhrase({
          stage: event.payload.stage, role: event.payload.role, lane: event.payload.lane, status: "starting",
        }),
        previewLines: [], startedAt: run.updatedAt, updatedAt: run.updatedAt, durationMs: 0, usage: EMPTY_USAGE(),
      });
      break;
    case "lane-stream": {
      const lane = run.lanes.get(event.payload.callId); if (!lane) break;
      lane.status = event.payload.state === "thinking" ? "thinking" : event.payload.state === "responding" ? "responding" : lane.status;
      lane.preview = event.payload.preview || lane.preview;
      lane.previewLines = [...lane.previewLines, event.payload.preview].filter(Boolean).slice(-20);
      lane.updatedAt = run.updatedAt;
      break;
    }
    case "lane-tool": {
      const lane = run.lanes.get(event.payload.callId); if (!lane) break;
      lane.status = event.payload.phase === "end" ? "responding" : "tool";
      lane.tool = event.payload.label;
      lane.updatedAt = run.updatedAt;
      break;
    }
    case "lane-activity": {
      const lane = run.lanes.get(event.payload.callId); if (!lane) break;
      lane.trail = event.payload.trail;
      if (event.payload.phrase) lane.phrase = event.payload.phrase;
      lane.updatedAt = run.updatedAt;
      break;
    }
    case "lane-retry": {
      const lane = run.lanes.get(event.payload.callId);
      if (lane) { lane.status = "retrying"; lane.attempt = event.payload.attempt; }
      run.needsAttention = true;
      run.terminalTitle = `kor ${STATUS_GLYPHS.attention} needs you`;
      break;
    }
    case "lane-done": {
      const lane = run.lanes.get(event.payload.callId); if (!lane) break;
      lane.status = event.payload.cancelled ? "cancelled" : event.payload.timedOut ? "timed_out" : event.payload.exitCode === 0 ? "completed" : "failed";
      lane.exitCode = event.payload.exitCode; lane.durationMs = event.payload.durationMs; lane.usage = event.payload.usage; lane.updatedAt = run.updatedAt;
      addUsage(run.usage, event.payload.usage);
      if (lane.status === "failed" || lane.status === "timed_out") {
        run.needsAttention = true;
        run.terminalTitle = `kor ${STATUS_GLYPHS.attention} needs you`;
      }
      break;
    }
    case "reduce-start":
      run.currentStage = `${event.payload.stage}-reduce`;
      break;
    case "reduce-done":
      if (event.payload.receipt) run.fusionReceipts.push(event.payload.receipt);
      else if (event.payload.fusion) {
        const fusion = event.payload.fusion as FusionSummaryView;
        run.fusionReceipts.push(`${STATUS_GLYPHS.fusion} ${event.payload.stage} fused: ${fusion.consensus}C/${fusion.conflicts.length}X`);
      }
      break;
    case "gate-sealed":
      run.gate.digest = event.payload.digest;
      break;
    case "gate-run":
      run.gate.round = event.payload.round;
      if (event.payload.phase === "baseline") run.gate.baseline = event.payload.color;
      else run.gate.final = event.payload.color;
      break;
    case "envelope":
      run.envelopes.push({
        verdict: event.payload.verdict, blocker: event.payload.blocker, high: event.payload.high,
        medium: event.payload.medium, low: event.payload.low, requiredFixes: event.payload.requiredFixes,
        laneVerdicts: event.payload.laneVerdicts,
      });
      break;
    case "writer-round":
      run.correctionRound = event.payload.corrections;
      run.currentStage = event.payload.stage;
      run.terminalTitle = `kor ● building ${event.payload.round}/${event.payload.corrections + 1}`;
      break;
    case "budget":
      run.budgetUsed = event.payload.used;
      run.budgetMax = event.payload.max;
      break;
    case "run-cancelled":
      run.status = "cancelled";
      run.finishedAt = run.updatedAt;
      run.artifactsDir = event.payload.artifactsDir || run.artifactsDir;
      run.terminalTitle = "kor ⊘ cancelled";
      next.lastRun = run;
      next.activeRun = undefined;
      break;
    case "run-done":
      run.ok = event.payload.ok;
      run.status = event.payload.ok ? "passed" : "failed";
      run.finishedAt = run.updatedAt;
      run.artifactsDir = event.payload.artifactsDir || run.artifactsDir;
      run.usage = event.payload.usage;
      run.terminalTitle = event.payload.ok ? "kor ✔ passed" : `kor ${STATUS_GLYPHS.attention} needs you`;
      next.lastRun = run;
      next.activeRun = undefined;
      break;
    default: {
      const _exhaustive: never = event;
      void _exhaustive;
      break;
    }
  }
  return next;
}

function stateGlyph(status: LaneStatus): string {
  switch (status) {
    case "starting": return STATUS_GLYPHS.starting;
    case "thinking": return STATUS_GLYPHS.thinking;
    case "tool":
    case "responding": return STATUS_GLYPHS.tool;
    case "completed": return STATUS_GLYPHS.passed;
    case "retrying": return STATUS_GLYPHS.retry;
    case "cancelled": return STATUS_GLYPHS.cancelled;
    case "failed":
    case "timed_out": return STATUS_GLYPHS.failed;
    case "queued": return STATUS_GLYPHS.queued;
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function stageGlyph(status: DeckStage["status"]): string {
  switch (status) {
    case "passed": return STATUS_GLYPHS.passed;
    case "failed": return STATUS_GLYPHS.failed;
    case "running": return STATUS_GLYPHS.running;
    case "queued": return STATUS_GLYPHS.queued;
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

function formatTrailLine(trail: ActivityTrailView[]): string {
  if (!trail.length) return "";
  return trail.map((item) => {
    const shown = item.targets.slice(0, 2);
    const extra = item.targets.length > 2 ? ` (+${item.targets.length - 2})` : "";
    return `${item.verb}${shown.length ? ` ${shown.join(", ")}${extra}` : ""}`;
  }).join(" · ");
}

interface DeckTheme {
  fg: (name: string, value: string) => string;
  bold: (value: string) => string;
}

export class MissionDeck implements Component {
  private snapshot: DeckSnapshot = zeroSnapshot();
  private mode: UiMode = getMissionUiMode();
  private focused = 0;
  private theme: DeckTheme;
  private overlayOpen = false;
  constructor(theme: DeckTheme) { this.theme = theme; }

  setSnapshot(snapshot: DeckSnapshot): void { this.snapshot = snapshot; }
  setMode(mode: UiMode): void { this.mode = mode; }
  cycleFocus(): void {
    const count = this.snapshot.activeRun?.lanes.size ?? 0;
    if (count) this.focused = (this.focused + 1) % count;
  }
  toggleOverlay(): void {
    this.overlayOpen = !this.overlayOpen;
    this.snapshot = { ...this.snapshot, overlayOpen: this.overlayOpen };
  }
  closeOverlay(): void {
    this.overlayOpen = false;
    this.snapshot = { ...this.snapshot, overlayOpen: false };
  }
  isOverlayOpen(): boolean { return this.overlayOpen; }
  focusedLane(): DeckLane | undefined {
    const run = this.snapshot.activeRun;
    if (!run) return undefined;
    const lanes = orderedLanes([...run.lanes.values()], Date.now());
    return lanes[this.focused % Math.max(1, lanes.length)];
  }
  invalidate(): void { /* state and theme are read on every render; no stale ANSI cache */ }

  private laneLines(lane: DeckLane, width: number, detailed: boolean, focused: boolean): string[] {
    const age = Math.max(0, Math.floor((Date.now() - lane.updatedAt) / 1000));
    const stalled = age >= 10 && !["completed", "failed", "timed_out", "cancelled"].includes(lane.status);
    const stale = stalled ? ` · ${STATUS_GLYPHS.stall} no output for ${age}s` : "";
    const family = familyFromModel(lane.model);
    const color = ["failed", "timed_out"].includes(lane.status) ? "error"
      : lane.status === "completed" ? "success"
        : lane.status === "retrying" || stalled ? "warning"
          : (FAMILY_COLORS[family] ?? "accent");
    const focus = focused ? `${STATUS_GLYPHS.focus} ` : "";
    const elapsed = formatDuration(lane.durationMs || (Date.now() - lane.startedAt));
    const usage = `${formatTokens(lane.usage.input + lane.usage.output)} tok · $${lane.usage.cost.toFixed(2)}`;
    const header = this.theme.fg(color, `${focus}${stateGlyph(lane.status)} ${displayModelName(lane.model)} (${lane.lane.toUpperCase()}) · ${lane.phrase}`)
      + this.theme.fg("muted", `  ${elapsed} · ${usage}${stale}`);
    if (!detailed) return fitLines([header], width);
    const trail = formatTrailLine(lane.trail);
    const activity = trail
      ? this.theme.fg("toolOutput", `  └ ${trail}`)
      : this.theme.fg("dim", `  └ ${lane.tool || lane.preview || "waiting for first event"}`);
    return fitLines([header, activity], width);
  }

  private overlayLines(lane: DeckLane, width: number): string[] {
    const lines = [
      this.theme.bold(`Lane inspect · ${displayModelName(lane.model)} (${lane.lane})`),
      this.theme.fg("muted", `${lane.role} · ${lane.stage} · ${lane.status} · attempt ${lane.attempt}`),
      this.theme.fg("muted", `usage ${lane.usage.turns}t · ${formatTokens(lane.usage.input + lane.usage.output)} tok · $${lane.usage.cost.toFixed(4)}`),
      this.theme.fg("accent", "Activity trail"),
      ...(formatTrailLine(lane.trail) ? [formatTrailLine(lane.trail)] : ["(no tools yet)"]),
      this.theme.fg("accent", "Recent preview"),
      ...lane.previewLines.slice(-8).map((line) => this.theme.fg("dim", line)),
    ];
    return fitLines(lines, width);
  }

  private timelineLines(run: DeckRun, width: number, tier: ReturnType<typeof layoutTier>): string[] {
    const stages = [...run.stages.values()];
    if (!stages.length) return [this.theme.fg("muted", `starting ${STATUS_GLYPHS.starting}`)];
    if (tier === "narrow") {
      return [this.theme.fg("accent", stages.map((stage) => `${stage.name} ${stageGlyph(stage.status)}`).join(" ▸ "))];
    }
    const lines = stages.map((stage) => timelineRow({
      glyph: stageGlyph(stage.status),
      name: stage.name,
      duration: stage.durationMs != null ? formatDuration(stage.durationMs) : undefined,
      cost: stage.cost != null ? `$${stage.cost.toFixed(2)}` : undefined,
      note: stage.name.includes("builder") && run.correctionRound
        ? `round ${run.correctionRound + 1}`
        : stage.note,
    }));
    if (run.fusionReceipts.length) lines.push(this.theme.fg("accent", run.fusionReceipts[run.fusionReceipts.length - 1]));
    return fitLines(lines, width);
  }

  render(width: number): string[] {
    if (this.mode === "off") return [];
    const run = this.snapshot.activeRun;
    if (!run) return [];
    const tier = layoutTier(width);
    const elapsed = Math.max(0, Math.floor((Date.now() - run.startedAt) / 1000));
    const header = this.theme.fg("customMessageLabel", this.theme.bold(`KOR MISSION DECK · /${run.workflow}`)) +
      this.theme.fg("dim", ` · ${run.profile} · ${run.currentStage} · ${elapsed}s · $${run.usage.cost.toFixed(4)}`);
    const gate = run.gate.digest ? ` · ${STATUS_GLYPHS.gate}#${run.gate.digest.slice(0, 8)} ${run.gate.baseline ?? ""}/${run.gate.final ?? ""}` : "";
    const budget = ` · calls ${run.budgetUsed}/${run.budgetMax}`;
    const lines = [header, ...this.timelineLines(run, width, tier).map((line, index) => index === 0 ? line + this.theme.fg("muted", `${gate}${budget}`) : line)];
    if (this.mode === "compact") return fitLines(lines, width);

    const lanes = orderedLanes([...run.lanes.values()], Date.now());
    if (!lanes.length) return fitLines([...lines, this.theme.fg("muted", `${STATUS_GLYPHS.starting} resolving profile and artifacts…`)], width);
    if (this.overlayOpen) {
      const focused = lanes[this.focused % lanes.length];
      return fitLines([...lines, ...this.overlayLines(focused, width), this.theme.fg("muted", "⇥ focus · ^K close inspect · esc cancel")], width);
    }
    const active = lanes.filter((lane) => !["completed", "failed", "timed_out", "cancelled"].includes(lane.status));
    const detailSet = new Set((active.length ? active : lanes.slice(0, 1)).map((lane) => lane.callId));
    const focused = lanes[this.focused % lanes.length];

    if (tier === "wide") {
      for (let index = 0; index < lanes.length; index += 2) {
        const left = lanes[index]; const right = lanes[index + 1];
        if (!right) { lines.push(...this.laneLines(left, width, detailSet.has(left.callId), left.callId === focused.callId)); continue; }
        const columns = new TwoCol((columnWidth) => ({
          left: this.laneLines(left, columnWidth, detailSet.has(left.callId), left.callId === focused.callId),
          right: this.laneLines(right, columnWidth, detailSet.has(right.callId), right.callId === focused.callId),
        }), this.theme.fg("dim", " │ "));
        lines.push(...columns.render(width));
      }
    } else if (tier === "standard") {
      lines.push(...this.laneLines(focused, width, true, true));
      for (const lane of lanes) if (lane.callId !== focused.callId) lines.push(...this.laneLines(lane, width, false, false));
    } else if (tier === "stacked") {
      for (const lane of lanes) lines.push(...this.laneLines(lane, width, detailSet.has(lane.callId), lane.callId === focused.callId));
    } else {
      const lane = active[0] ?? lanes[0];
      lines.push(...this.laneLines(lane, width, false, lane.callId === focused.callId));
    }
    if (run.envelopes.length) {
      const last = run.envelopes[run.envelopes.length - 1];
      const lanePart = last.laneVerdicts
        ? ` · ARCHITECT: ${last.laneVerdicts.architect} / BUILDER: ${last.laneVerdicts.builder}`
        : "";
      lines.push(this.theme.fg("muted", `Envelope ${last.verdict}${lanePart} · BLOCKER ${last.blocker} · HIGH ${last.high} · fixes ${last.requiredFixes}`));
    }
    lines.push(this.theme.fg("dim", "⇥ focus · ^K inspect · esc cancel"));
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
      if ((ctx as { mode?: string }).mode === "text") disposers.push(missionEvents.subscribe((event) => process.stderr.write(`${eventLineLog(event)}\n`)));
      sessionCleanup = () => disposers.splice(0).forEach((dispose) => dispose());
      return;
    }

    ctx.ui.setWidget("kor-mission-deck", (tui, theme) => {
      const deckTheme: DeckTheme = {
        fg: (name, value) => theme.fg(name as Parameters<typeof theme.fg>[0], value),
        bold: (value) => theme.bold(value),
      };
      component = new MissionDeck(deckTheme); component.setSnapshot(snapshot); component.setMode(getMissionUiMode());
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
      disposers.push(missionEvents.subscribe((event) => {
        snapshot = applyDeckEvent(snapshot, event);
        updateElapsed();
        requestRender();
        if (getMissionUiMode() === "off") ctx.ui.notify(eventLineLog(event), event.kind === "run-done" && !event.payload.ok ? "error" : "info");
      }));
      disposers.push(() => { if (throttle) clearTimeout(throttle); if (elapsed) clearInterval(elapsed); throttle = undefined; elapsed = undefined; });
      return component;
    }, { placement: "aboveEditor" });

    disposers.push(installMissionFooter(ctx as Parameters<typeof installMissionFooter>[0], () => snapshot, requestRender));
    disposers.push(ctx.ui.onTerminalInput?.((data: string) => {
      if (data === "\t") { component?.cycleFocus(); requestRender(); return { consume: true }; }
      if (data === "\u000b") { // Ctrl+K
        component?.toggleOverlay();
        requestRender();
        return { consume: true };
      }
      if (component?.isOverlayOpen() && data !== "\u001b") {
        component.closeOverlay();
        requestRender();
        return { consume: true };
      }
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
