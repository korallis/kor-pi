/**
 * Generate Mission Deck 2.0 validation PNGs from the production renderer.
 * Usage: node scripts/generate-validation-screenshots.mjs [outputDir]
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { applyDeckEvent, MissionDeck } from "../extensions/tui/deck.ts";
import { buildMissionReport } from "../extensions/kernel/report.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(process.argv[2] ?? resolve(root, "validation/run-1"));
const FIXED_NOW = 1_750_000_002_500;
const originalNow = Date.now;
Date.now = () => FIXED_NOW;

const theme = {
  fg: (_name, value) => value,
  bg: (_name, value) => value,
  bold: (value) => value,
};

function event(workflow, kind, payload, sequence) {
  return {
    kind,
    runId: `${workflow}-validation`,
    workflow,
    timestamp: new Date(1_750_000_000_000 + sequence * 100).toISOString(),
    sequence,
    payload,
  };
}

function buildSnapshot(workflow, events) {
  let snapshot = { version: 0 };
  for (const [kind, payload] of events) {
    snapshot = applyDeckEvent(snapshot, event(workflow, kind, payload, snapshot.version + 1));
  }
  return snapshot;
}

const usage = (turns, input, output, cost) => ({ turns, input, output, cacheRead: 0, cacheWrite: 0, cost });
const runStart = {
  profile: "sota",
  architect: "claude-agent-sdk/claude-fable-5",
  builder: "openai-codex/gpt-5.6-sol",
  maxCalls: 64,
  maxParallel: 4,
  artifactsDir: "/tmp/kor-pi-validation",
};

const coordinateLive = buildSnapshot("coordinate", [
  ["run-start", runStart],
  ["stage-start", { stage: "scout", role: "scout", topology: "fused-read" }],
  ["lane-spawn", { callId: "scout-a", stage: "scout", lane: "architect", role: "scout", model: "claude-agent-sdk/claude-fable-5", thinking: "xhigh", tools: ["read"], attempt: 1 }],
  ["lane-spawn", { callId: "scout-b", stage: "scout", lane: "builder", role: "scout", model: "openai-codex/gpt-5.6-sol", thinking: "xhigh", tools: ["read"], attempt: 1 }],
  ["lane-activity", {
    callId: "scout-a",
    trail: [
      { verb: "read", targets: ["extensions/kernel/index.ts", "extensions/commands.ts"], count: 2, state: "done" },
      { verb: "grep", targets: ["runPair", "reducePair"], count: 2, state: "done" },
    ],
    phrase: "mapping the repository (breadth)",
  }],
  ["lane-activity", {
    callId: "scout-b",
    trail: [
      { verb: "read", targets: ["extensions/kernel/intelligence.ts"], count: 1, state: "done" },
      { verb: "bash", targets: ["bun run test"], count: 1, state: "start" },
    ],
    phrase: "tracing scout → plan → gate path (depth)",
  }],
  ["lane-stream", { callId: "scout-a", state: "thinking", preview: "breadth map of fusion topologies" }],
  ["lane-tool", { callId: "scout-b", phase: "start", label: "read extensions/kernel/intelligence.ts" }],
  ["budget", { used: 6, max: 64 }],
  ["reduce-done", {
    stage: "scout",
    callId: "r1",
    ok: true,
    receipt: "⚗ scout fused: 9 consensus · 2 conflicts resolved · A-only 3 · B-only 1 · 0 discarded",
  }],
  ["gate-sealed", { stage: "build", digest: "a1b2c3d4e5f67890" }],
  ["gate-run", { round: 0, phase: "baseline", color: "RED", exitCode: 1, digest: "a1b2c3d4e5f67890" }],
  ["stage-start", { stage: "plan", role: "planner", topology: "fused-read" }],
  ["stage-done", { stage: "plan", ok: true }],
  ["stage-start", { stage: "build", role: "builder", topology: "gated-write" }],
  ["envelope", {
    stage: "review",
    verdict: "PASS WITH NOTES",
    blocker: 0,
    high: 0,
    medium: 1,
    low: 0,
    requiredFixes: 0,
    laneVerdicts: { architect: "PASS WITH NOTES", builder: "PASS" },
  }],
]);

const fusionLive = buildSnapshot("fusion", [
  ["run-start", { ...runStart, maxCalls: 3, maxParallel: 2 }],
  ["stage-start", { stage: "fusion", role: "worker", topology: "fused-read" }],
  ["budget", { used: 2, max: 3 }],
  ["lane-spawn", { callId: "fusion-a", stage: "fusion", lane: "architect", role: "worker", model: "claude-agent-sdk/claude-fable-5", thinking: "xhigh", tools: ["read"], attempt: 1 }],
  ["lane-spawn", { callId: "fusion-b", stage: "fusion", lane: "builder", role: "worker", model: "openai-codex/gpt-5.6-sol", thinking: "xhigh", tools: ["read"], attempt: 1 }],
  ["lane-activity", {
    callId: "fusion-a",
    trail: [{ verb: "read", targets: ["docs/fusionspec.md"], count: 1, state: "done" }],
    phrase: "drafting constraints and failure modes",
  }],
  ["lane-activity", {
    callId: "fusion-b",
    trail: [{ verb: "read", targets: ["package.json"], count: 1, state: "done" }],
    phrase: "probing concrete implementation paths",
  }],
  ["lane-stream", { callId: "fusion-a", state: "thinking", preview: "mapping constraints and failure modes" }],
  ["lane-tool", { callId: "fusion-b", phase: "start", label: "read package.json" }],
  ["reduce-start", { stage: "fusion", role: "worker" }],
  ["reduce-done", {
    stage: "fusion",
    callId: "r-fusion",
    ok: true,
    receipt: "⚗ fusion fused: 4 consensus · 1 conflict resolved · A-only 1 · B-only 2 · 0 discarded",
  }],
]);

function escapeXml(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function renderSvg(lines, width, title, subtitle) {
  const charWidth = 8.35;
  const lineHeight = 19;
  const paddingX = 24;
  const headerHeight = 48;
  const svgWidth = Math.ceil(width * charWidth + paddingX * 2);
  const svgHeight = headerHeight + Math.max(lines.length, 1) * lineHeight + 24;
  const text = lines.map((line, index) =>
    `<text x="${paddingX}" y="${headerHeight + 17 + index * lineHeight}" class="terminal-line">${escapeXml(line)}</text>`,
  ).join("\n  ");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${svgWidth}" height="${svgHeight}" viewBox="0 0 ${svgWidth} ${svgHeight}" role="img" aria-labelledby="title desc">
  <title id="title">${escapeXml(title)}</title>
  <desc id="desc">${escapeXml(subtitle)}</desc>
  <rect width="100%" height="100%" rx="12" fill="#0d1117"/>
  <circle cx="22" cy="20" r="5" fill="#ff5f57"/><circle cx="39" cy="20" r="5" fill="#febc2e"/><circle cx="56" cy="20" r="5" fill="#28c840"/>
  <text x="${svgWidth / 2}" y="25" text-anchor="middle" class="title">${escapeXml(title)}</text>
  <line x1="0" y1="38" x2="${svgWidth}" y2="38" stroke="#30363d"/>
  ${text}
  <style>
    .title { fill: #8b949e; font: 12px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
    .terminal-line { fill: #e6edf3; font: 14px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; white-space: pre; }
  </style>
</svg>\n`;
}

function deckLines(snapshot, width, mode = "full", overlay = false) {
  const deck = new MissionDeck(theme);
  deck.setSnapshot(snapshot);
  deck.setMode(mode);
  if (overlay) deck.toggleOverlay();
  return deck.render(width);
}

function footerLines(snapshot, width) {
  const run = snapshot.activeRun;
  if (!run) return ["⚡ KOR · sota · ready"];
  const lanes = [...run.lanes.values()];
  const active = lanes.filter((lane) => !["completed", "failed", "timed_out", "cancelled"].includes(lane.status)).length;
  const byModel = new Map();
  for (const lane of lanes) byModel.set(lane.model, (byModel.get(lane.model) ?? 0) + lane.usage.cost);
  const familySplit = [...byModel.entries()]
    .map(([model, cost]) => `${model.split("/").pop()} $${cost.toFixed(2)}`)
    .join(" / ") || `$${run.usage.cost.toFixed(2)}`;
  const line = `⚡ ${run.profile} · ● ${run.workflow}/${run.currentStage || "starting"} · ${active} children · ${run.budgetUsed}/${run.budgetMax} · ${familySplit} · ⇥ focus · ^K inspect · esc cancel`;
  return [line.length > width ? `${line.slice(0, width - 1)}…` : line];
}

const reportMarkdown = buildMissionReport({
  workflow: "coordinate",
  profile: "sota",
  ok: true,
  startedAt: "2026-07-24T09:00:00.000Z",
  finishedAt: "2026-07-24T09:08:12.000Z",
  calls: [
    { id: "scout-a", role: "scout", lane: "architect", stage: "scout", model: "claude-agent-sdk/claude-fable-5", durationMs: 8400, usage: { input: 18200, output: 2100, cost: 0.0612, turns: 3 }, exitCode: 0 },
    { id: "scout-b", role: "scout", lane: "builder", stage: "scout", model: "openai-codex/gpt-5.6-sol", durationMs: 9100, usage: { input: 21400, output: 2900, cost: 0.0785, turns: 4 }, exitCode: 0 },
    { id: "plan-a", role: "planner", lane: "architect", stage: "plan", model: "claude-agent-sdk/claude-fable-5", durationMs: 12000, usage: { input: 24000, output: 4200, cost: 0.11, turns: 2 }, exitCode: 0 },
    { id: "build-b", role: "builder", lane: "builder", stage: "build", model: "openai-codex/gpt-5.6-sol", durationMs: 45000, usage: { input: 52000, output: 9800, cost: 0.42, turns: 8 }, exitCode: 0 },
  ],
  fusionReceipts: [
    {
      stage: "scout",
      summary: {
        consensus: 9,
        conflicts: [
          { topic: "search breadth", resolution: "keep both lenses", evidence: "complementary briefs" },
          { topic: "tool budget", resolution: "prefer depth trace", evidence: "builder trail" },
        ],
        aOnly: 3,
        bOnly: 1,
        discarded: [],
      },
    },
  ],
  gate: { digest: "a1b2c3d4e5f67890", baseline: "RED", final: "GREEN", corrections: 0 },
  envelopes: [
    { stage: "review", verdict: "PASS WITH NOTES", laneVerdicts: { architect: "PASS WITH NOTES", builder: "PASS" }, blocker: 0, high: 0, requiredFixes: 0 },
  ],
  changesetStat: "12 files changed, 420 insertions(+), 88 deletions(-)",
  artifactNames: ["summary.json", "mission-report.md", "provenance.json", "gate.sh"],
  fusedMarkdown: "Coordinate run completed with complementary scout briefs and anonymized reduction.",
});

function svgToPng(svgPath, pngPath) {
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const chromeResult = spawnSync(chrome, [
    "--headless=new",
    "--disable-gpu",
    "--no-sandbox",
    `--screenshot=${pngPath}`,
    "--default-background-color=0d1117",
    "--window-size=1600,900",
    `file://${svgPath}`,
  ], { encoding: "utf8" });
  if (chromeResult.status === 0) return;
  const magickResult = spawnSync("magick", [
    "-background", "#0d1117",
    "-font", "Menlo-Regular",
    svgPath,
    pngPath,
  ], { encoding: "utf8" });
  if (magickResult.status !== 0) {
    throw new Error(
      `svg→png failed for ${svgPath}: chrome=${chromeResult.stderr || chromeResult.stdout}; magick=${magickResult.stderr || magickResult.stdout}`,
    );
  }
}

await mkdir(outputDir, { recursive: true });

const shots = [
  {
    slug: "08-mission-deck-lane-activity",
    title: "Mission Deck — lane activity cards",
    subtitle: "Model-first cards with complementary phrases and collapsed activity trails",
    lines: deckLines(coordinateLive, 160),
    width: 160,
  },
  {
    slug: "08-mission-deck-fusion-receipt",
    title: "Mission Deck — fusion receipt",
    subtitle: "Timeline with fusion receipt after anonymized reduction",
    lines: deckLines(fusionLive, 160),
    width: 160,
  },
  {
    slug: "08-mission-deck-timeline-gate",
    title: "Mission Deck — stage timeline + gate",
    subtitle: "Stage rail with durations/costs, sealed gate, and both-lane envelope",
    lines: deckLines(coordinateLive, 160),
    width: 160,
  },
  {
    slug: "08-mission-deck-overlay",
    title: "Mission Deck — focus overlay (Ctrl+K)",
    subtitle: "Lane inspect overlay with activity trail and recent preview",
    lines: deckLines(coordinateLive, 120, "full", true),
    width: 120,
  },
  {
    slug: "08-mission-deck-compact",
    title: "Mission Deck — compact mode",
    subtitle: "Compact presentation: timeline/header only",
    lines: deckLines(coordinateLive, 80, "compact"),
    width: 80,
  },
  {
    slug: "08-mission-deck-footer",
    title: "Mission Deck — per-family footer",
    subtitle: "Footer with active children, budget, and per-model cost split",
    lines: footerLines(coordinateLive, 160),
    width: 160,
  },
  {
    slug: "08-mission-report",
    title: "Mission report — end-of-run",
    subtitle: "Structured mission report with stage table, fusion receipts, gate, envelopes",
    lines: reportMarkdown.split("\n"),
    width: 100,
  },
];

const manifest = [];
for (const shot of shots) {
  const svgPath = resolve(outputDir, `${shot.slug}.svg`);
  const pngPath = resolve(outputDir, `${shot.slug}.png`);
  const txtPath = resolve(outputDir, `${shot.slug}.txt`);
  await writeFile(svgPath, renderSvg(shot.lines, shot.width, shot.title, shot.subtitle));
  await writeFile(txtPath, `${shot.title}\n${shot.subtitle}\n\n${shot.lines.join("\n")}\n`);
  svgToPng(svgPath, pngPath);
  manifest.push({ slug: shot.slug, title: shot.title, png: `${shot.slug}.png`, txt: `${shot.slug}.txt` });
  console.log(`Wrote ${shot.slug}.png`);
}

await writeFile(resolve(outputDir, "08-screenshots-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
Date.now = originalNow;
console.log(`Generated ${manifest.length} Mission Deck validation screenshots in ${outputDir}`);
