import * as fs from "node:fs";
import * as path from "node:path";
import type { FusionSummary } from "./intelligence.ts";
import { formatFusionReceipt } from "./intelligence.ts";

export interface ReportCall {
  id: string;
  role: string;
  lane: string;
  stage: string;
  model: string;
  durationMs: number;
  usage: { input: number; output: number; cost: number; turns: number };
  exitCode: number;
}

export interface MissionReportInput {
  workflow: string;
  profile: string;
  ok: boolean;
  startedAt: string;
  finishedAt: string;
  calls: ReportCall[];
  fusionReceipts: Array<{ stage: string; summary: FusionSummary }>;
  gate?: { digest?: string; baseline?: string; final?: string; corrections?: number };
  envelopes?: Array<{ stage: string; verdict: string; laneVerdicts?: { architect: string; builder: string }; blocker?: number; high?: number; requiredFixes?: number }>;
  changesetStat?: string;
  artifactNames: string[];
  fusedMarkdown?: string;
}

export function buildMissionReport(input: MissionReportInput): string {
  const byStage = new Map<string, { durationMs: number; cost: number; ok: boolean }>();
  const byModel = new Map<string, { cost: number; tokens: number }>();
  for (const call of input.calls) {
    const stageKey = call.stage.replace(/-architect$|-builder$|-reducer$|-retry$/g, "");
    const stage = byStage.get(stageKey) ?? { durationMs: 0, cost: 0, ok: true };
    stage.durationMs += call.durationMs;
    stage.cost += call.usage.cost;
    if (call.exitCode !== 0) stage.ok = false;
    byStage.set(stageKey, stage);
    const model = byModel.get(call.model) ?? { cost: 0, tokens: 0 };
    model.cost += call.usage.cost;
    model.tokens += call.usage.input + call.usage.output;
    byModel.set(call.model, model);
  }
  const totalCost = [...byModel.values()].reduce((sum, item) => sum + item.cost, 0) || 1;
  const lines: string[] = [
    `# Mission report — /${input.workflow}`,
    "",
    `- Profile: ${input.profile}`,
    `- Result: ${input.ok ? "PASS" : "FAIL"}`,
    `- Started: ${input.startedAt}`,
    `- Finished: ${input.finishedAt}`,
    "",
    "## Stage table",
    "",
    "| Stage | Duration | Cost | Outcome |",
    "|---|---:|---:|---|",
  ];
  for (const [stage, info] of byStage) {
    lines.push(`| ${stage} | ${(info.durationMs / 1000).toFixed(1)}s | $${info.cost.toFixed(4)} | ${info.ok ? "ok" : "fail"} |`);
  }
  lines.push("", "## Per-model usage", "");
  for (const [model, info] of byModel) {
    const pct = Math.round((info.cost / totalCost) * 100);
    lines.push(`- ${model}: $${info.cost.toFixed(4)} · ${pct}% · ${info.tokens} tok`);
  }
  if (input.fusionReceipts.length) {
    lines.push("", "## Fusion receipts", "");
    for (const receipt of input.fusionReceipts) lines.push(`- ${formatFusionReceipt(receipt.stage, receipt.summary)}`);
  }
  if (input.gate) {
    lines.push("", "## Gate lifecycle", "");
    lines.push(`- digest #${input.gate.digest?.slice(0, 12) ?? "n/a"} · baseline ${input.gate.baseline ?? "?"} · final ${input.gate.final ?? "?"} · corrections ${input.gate.corrections ?? 0}`);
  }
  if (input.envelopes?.length) {
    lines.push("", "## Envelopes", "");
    for (const envelope of input.envelopes) {
      const lanes = envelope.laneVerdicts ? ` · ARCHITECT: ${envelope.laneVerdicts.architect} / BUILDER: ${envelope.laneVerdicts.builder}` : "";
      lines.push(`- ${envelope.stage}: ${envelope.verdict}${lanes} · BLOCKER ${envelope.blocker ?? 0} · HIGH ${envelope.high ?? 0} · fixes ${envelope.requiredFixes ?? 0}`);
    }
  }
  if (input.changesetStat) {
    lines.push("", "## Diffstat", "", "```", input.changesetStat.trim() || "(no changes)", "```");
  }
  lines.push("", "## Artifact tree", "");
  for (const name of input.artifactNames) lines.push(`- ${name}`);
  if (input.fusedMarkdown?.trim()) {
    lines.push("", "## Fused markdown", "", input.fusedMarkdown.trim());
  }
  return `${lines.join("\n")}\n`;
}

export async function listArtifactNames(dir: string): Promise<string[]> {
  const names: string[] = [];
  async function walk(current: string, prefix = ""): Promise<void> {
    const entries = await fs.promises.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(path.join(current, entry.name), relative);
      else names.push(relative);
    }
  }
  await walk(dir);
  return names.sort();
}
