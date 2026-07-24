import { createHash } from "node:crypto";
import type { LaneName, ThinkingLevel } from "../config.ts";

export interface FusionSummary {
  consensus: number;
  conflicts: Array<{ topic: string; resolution: string; evidence: string }>;
  aOnly: number;
  bOnly: number;
  discarded: Array<{ claim: string; reason: string }>;
}

export interface AgreementSignal {
  score: number;
  highAgreement: boolean;
  overlappingPaths: string[];
  aPaths: string[];
  bPaths: string[];
}

export interface ActivityTrailItem {
  verb: string;
  targets: string[];
  count: number;
  state: "running" | "done";
}

export interface ClaimRecord {
  claim: string;
  command?: string;
  expected?: string;
}

export interface ClaimVerdict {
  claim: string;
  verdict: "CONFIRMED" | "REFUTED" | "UNVERIFIABLE";
  evidence: string;
}

export interface ChangeSet {
  status: string;
  stat: string;
  diff: string;
  warning?: string;
}

const PATH_RE = /(?:^|[\s`"'(])((?:[\w.-]+\/)+[\w.-]+\.[a-zA-Z0-9]+)(?:$|[\s`"')])/g;
const CLAIM_RE = /^\s*(?:\d+\.\s*)?CLAIM:\s*(.+)$/gim;
const HIGH_AGREEMENT = 0.72;
export const DIFF_TRUNCATION_CHARS = 80_000;
export const ACTIVITY_RING_SIZE = 30;

export function displayModelName(model: string): string {
  const id = model.split("/").pop() ?? model;
  return id.replace(/^claude-/, "").replace(/^gpt-/, "GPT-").replace(/-/g, " ");
}

export function hashSeed(runId: string, stage: string): number {
  const hex = createHash("sha256").update(`${runId}:${stage}`).digest("hex").slice(0, 8);
  return Number.parseInt(hex, 16);
}

export function reducerOrder(runId: string, stage: string): ["a", "b"] | ["b", "a"] {
  return hashSeed(runId, stage) % 2 === 0 ? ["a", "b"] : ["b", "a"];
}

export function reducerLaneForStage(runId: string, stage: string, pinNonAuthoring: boolean): LaneName {
  if (pinNonAuthoring) return "architect";
  return hashSeed(runId, `${stage}:lane`) % 2 === 0 ? "architect" : "builder";
}

export function extractPaths(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PATH_RE)) found.add(match[1]);
  return [...found].sort();
}

export function agreementSignal(aText: string, bText: string): AgreementSignal {
  const aPaths = extractPaths(aText);
  const bPaths = extractPaths(bText);
  const aSet = new Set(aPaths);
  const bSet = new Set(bPaths);
  const overlappingPaths = aPaths.filter((path) => bSet.has(path));
  const union = new Set([...aPaths, ...bPaths]);
  const pathScore = union.size === 0 ? 0.5 : overlappingPaths.length / union.size;
  const aTokens = new Set(aText.toLowerCase().split(/\W+/).filter((token) => token.length > 3));
  const bTokens = new Set(bText.toLowerCase().split(/\W+/).filter((token) => token.length > 3));
  let shared = 0;
  for (const token of aTokens) if (bTokens.has(token)) shared += 1;
  const tokenUnion = aTokens.size + bTokens.size - shared;
  const tokenScore = tokenUnion === 0 ? 0.5 : shared / tokenUnion;
  const score = Number(((pathScore * 0.55) + (tokenScore * 0.45)).toFixed(4));
  return { score, highAgreement: score >= HIGH_AGREEMENT, overlappingPaths, aPaths, bPaths };
}

export function parseFusionHeader(text: string): { summary: FusionSummary; narrative: string } {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*\n([\s\S]*?)```/i)?.[1]?.trim();
  const candidates = [
    fenced,
    trimmed.startsWith("{") ? trimmed.slice(0, trimmed.indexOf("\n}") + 2) : undefined,
    (() => {
      const start = trimmed.indexOf("{");
      const end = trimmed.indexOf("}", start);
      if (start < 0 || end < 0) return undefined;
      // Prefer the first JSON object that looks like the header (may span lines).
      let depth = 0;
      for (let index = start; index < trimmed.length; index += 1) {
        const char = trimmed[index];
        if (char === "{") depth += 1;
        else if (char === "}") {
          depth -= 1;
          if (depth === 0) return trimmed.slice(start, index + 1);
        }
      }
      return undefined;
    })(),
  ].filter(Boolean) as string[];
  for (const candidate of candidates) {
    try {
      const raw = JSON.parse(candidate) as Record<string, unknown>;
      if (typeof raw.consensus !== "number" || typeof raw.aOnly !== "number" || typeof raw.bOnly !== "number") continue;
      if (!Array.isArray(raw.conflicts) || !Array.isArray(raw.discarded)) continue;
      const summary: FusionSummary = {
        consensus: raw.consensus,
        aOnly: raw.aOnly,
        bOnly: raw.bOnly,
        conflicts: raw.conflicts.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("invalid conflict");
          const conflict = item as Record<string, unknown>;
          return {
            topic: String(conflict.topic ?? "").trim(),
            resolution: String(conflict.resolution ?? "").trim(),
            evidence: String(conflict.evidence ?? "").trim(),
          };
        }),
        discarded: raw.discarded.map((item) => {
          if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("invalid discarded");
          const discarded = item as Record<string, unknown>;
          return { claim: String(discarded.claim ?? "").trim(), reason: String(discarded.reason ?? "").trim() };
        }),
      };
      if (summary.conflicts.some((item) => !item.topic || !item.resolution || !item.evidence)) throw new Error("incomplete conflict");
      if (summary.discarded.some((item) => !item.claim || !item.reason)) throw new Error("incomplete discarded");
      const narrative = trimmed.slice(trimmed.indexOf(candidate) + candidate.length).replace(/^\s*```(?:json)?\s*/i, "").replace(/^\s*```\s*/, "").trim();
      return { summary, narrative: narrative || trimmed };
    } catch {
      /* try next candidate */
    }
  }
  throw new Error("malformed fusion header: expected JSON {consensus,conflicts,aOnly,bOnly,discarded}");
}

export function extractClaims(writerText: string): ClaimRecord[] {
  const claims: ClaimRecord[] = [];
  for (const match of writerText.matchAll(CLAIM_RE)) {
    const claim = match[1].trim();
    if (!claim) continue;
    const commandMatch = claim.match(/`([^`]+)`/);
    claims.push({ claim, command: commandMatch?.[1], expected: /pass|green|ok|succeed/i.test(claim) ? "pass" : undefined });
  }
  if (claims.length) return claims;
  const section = writerText.match(/Validation commands with pass\/fail results[\s\S]*?(?=\n#|\n\d+\.\s+[A-Z]|$)/i)?.[0] ?? "";
  for (const line of section.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || /^validation commands/i.test(trimmed) || trimmed === "3.") continue;
    if (/^\d+\./.test(trimmed) || /^-/.test(trimmed) || /`/.test(trimmed)) {
      const command = trimmed.match(/`([^`]+)`/)?.[1];
      claims.push({ claim: trimmed.replace(/^[-*\d.]+\s*/, ""), command });
    }
  }
  return claims;
}

export function collapseToolEvents(labels: string[]): ActivityTrailItem[] {
  const trail: ActivityTrailItem[] = [];
  for (const label of labels) {
    const parts = label.trim().split(/\s+/);
    const verb = (parts[0] || "tool").toLowerCase();
    const target = parts.slice(1).join(" ").trim();
    const last = trail[trail.length - 1];
    if (last && last.verb === verb && last.state === "done") {
      if (target && !last.targets.includes(target)) last.targets.push(target);
      last.count += 1;
      continue;
    }
    trail.push({ verb, targets: target ? [target] : [], count: 1, state: "done" });
  }
  return trail.slice(-ACTIVITY_RING_SIZE);
}

export function formatTrail(trail: ActivityTrailItem[]): string {
  if (!trail.length) return "";
  return trail.map((item) => {
    const shown = item.targets.slice(0, 2);
    const extra = item.targets.length > 2 ? ` (+${item.targets.length - 2})` : "";
    const targets = shown.length ? ` ${shown.join(", ")}${extra}` : "";
    const count = item.count > 1 && item.targets.length <= 1 ? ` x${item.count}` : "";
    return `${item.verb}${targets}${count}`;
  }).join(" · ");
}

export function activityPhrase(input: { stage: string; role: string; lane: string; status: string; brief?: string }): string {
  const stage = input.stage.toLowerCase();
  const role = input.role.toLowerCase();
  const lane = input.lane.toLowerCase();
  if (stage.includes("validator")) return "designing the acceptance gate";
  if (stage.includes("review-correction") || /builder-round-([2-9]|\d{2,})/.test(stage)) return `fixing gate failures (${stage})`;
  if (stage.includes("builder-round")) return "implementing against the sealed gate";
  if (stage.includes("verify-claims") || stage.includes("claim")) return "verifying writer claims cross-family";
  if (stage.includes("reducer") || role === "reducer") return "adjudicating anonymized sources";
  if (role === "scout" && lane === "architect") return "mapping the repository (breadth)";
  if (role === "scout" && lane === "builder") return "tracing the feature path (depth)";
  if (role === "planner" && stage.includes("red-team")) return "red-teaming the plan";
  if (role === "planner" && stage.includes("revise")) return "revising the plan against rebuttals";
  if (role === "planner" && lane === "architect") return "authoring the implementation plan";
  if (role === "planner") return "planning the change";
  if (role === "reviewer" && lane === "architect") return "reviewing the diff — adversarial lens";
  if (role === "reviewer") return "reviewing implementation fidelity";
  if (role === "security-reviewer" && lane === "architect") return "security-reviewing — adversarial lens";
  if (role === "security-reviewer") return "security-reviewing implementation fidelity";
  if (role === "documenter") return "assessing documentation needs";
  if (role === "builder") return "writing under the immutable gate";
  if (input.brief?.includes("breadth")) return "mapping the repository (breadth)";
  if (input.brief?.includes("depth")) return "tracing the feature path (depth)";
  return `${input.status} on ${role}`;
}

export function thinkingRank(level: ThinkingLevel): number {
  const order: ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
  return order.indexOf(level);
}

export function clampThinking(level: ThinkingLevel, ceiling: ThinkingLevel): ThinkingLevel {
  return thinkingRank(level) > thinkingRank(ceiling) ? ceiling : level;
}

export function truncateWithNote(value: string, max: number, label: string): { text: string; truncated: boolean } {
  if (value.length <= max) return { text: value, truncated: false };
  return {
    text: `${value.slice(0, max)}\n\n[kor-pi: ${label} truncated at ${max} chars]\n`,
    truncated: true,
  };
}

export function buildCorrectionPrompt(input: {
  request: string;
  fusedPlan: string;
  learnings: string;
  gateFailure: string;
  round: number;
}): string {
  return [
    `Correct the implementation (round ${input.round}). You are the only writer. Preserve valid work.`,
    "The immutable acceptance gate is external; do not search for or alter it.",
    "",
    "ORIGINAL REQUEST:",
    input.request,
    "",
    "FUSED PLAN:",
    input.fusedPlan,
    "",
    "LEARNINGS FROM PRIOR ROUNDS:",
    input.learnings.trim() || "- (none yet)",
    "",
    "CURRENT IMMUTABLE GATE FAILURE:",
    input.gateFailure,
  ].join("\n");
}

export function appendLearningBullet(existing: string, bullet: string): string {
  const header = "# Builder learnings\n\n";
  const body = existing.trim().startsWith("#") ? existing.trim() : `${header}${existing.trim()}`.trim();
  const lines = body.endsWith("\n") ? body : `${body}\n`;
  return `${lines}- ${bullet.trim()}\n`;
}

export function formatFusionReceipt(stage: string, summary: FusionSummary): string {
  const conflicts = summary.conflicts.length;
  return `⚗ ${stage} fused: ${summary.consensus} consensus · ${conflicts} conflicts resolved · A-only ${summary.aOnly} · B-only ${summary.bOnly} · ${summary.discarded.length} discarded`;
}
