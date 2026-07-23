import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { applyDeckEvent, MissionDeck } from "../extensions/tui/deck.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outputDir = resolve(root, "docs/images");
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
    runId: `${workflow}-readme`,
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
  artifactsDir: "/tmp/kor-pi-readme",
};

const coordinate = buildSnapshot("coordinate", [
  ["run-start", runStart],
  ["stage-start", { stage: "scout", role: "scout", topology: "fused-read" }],
  ["lane-spawn", { callId: "scout-a", stage: "scout", lane: "architect", role: "scout", model: "claude-agent-sdk/claude-fable-5", thinking: "xhigh", tools: ["read"], attempt: 1 }],
  ["lane-done", { callId: "scout-a", exitCode: 0, durationMs: 8_400, usage: usage(3, 18_200, 2_100, 0.0612), timedOut: false, cancelled: false }],
  ["lane-spawn", { callId: "scout-b", stage: "scout", lane: "builder", role: "scout", model: "openai-codex/gpt-5.6-sol", thinking: "xhigh", tools: ["read"], attempt: 1 }],
  ["lane-done", { callId: "scout-b", exitCode: 0, durationMs: 9_100, usage: usage(4, 21_400, 2_900, 0.0785), timedOut: false, cancelled: false }],
  ["stage-done", { stage: "scout", ok: true }],
  ["stage-start", { stage: "plan", role: "planner", topology: "fused-read" }],
  ["stage-done", { stage: "plan", ok: true }],
  ["stage-start", { stage: "build", role: "builder", topology: "gated-write" }],
  ["stage-done", { stage: "build", ok: true }],
  ["stage-start", { stage: "review", role: "reviewer", topology: "fused-review" }],
  ["budget", { used: 18, max: 64 }],
  ["gate-sealed", { stage: "build", digest: "a1b2c3d4e5f6" }],
  ["gate-run", { round: 0, phase: "baseline", color: "RED", exitCode: 1, digest: "a1b2c3d4e5f6" }],
  ["gate-run", { round: 1, phase: "final", color: "GREEN", exitCode: 0, digest: "a1b2c3d4e5f6" }],
  ["lane-spawn", { callId: "review-a", stage: "review", lane: "architect", role: "reviewer", model: "claude-agent-sdk/claude-fable-5", thinking: "xhigh", tools: ["read", "bash"], attempt: 1 }],
  ["lane-stream", { callId: "review-a", state: "thinking", preview: "checking behavior against the sealed acceptance gate" }],
  ["lane-spawn", { callId: "review-b", stage: "review", lane: "builder", role: "reviewer", model: "openai-codex/gpt-5.6-sol", thinking: "xhigh", tools: ["read", "bash"], attempt: 1 }],
  ["lane-tool", { callId: "review-b", phase: "start", label: "bun run test" }],
  ["envelope", { stage: "review", verdict: "PASS WITH NOTES", blocker: 0, high: 0, medium: 1, low: 0, requiredFixes: 0 }],
]);

const fusion = buildSnapshot("fusion", [
  ["run-start", { ...runStart, maxCalls: 3, maxParallel: 2 }],
  ["stage-start", { stage: "fusion", role: "planner", topology: "fused-read" }],
  ["budget", { used: 2, max: 3 }],
  ["lane-spawn", { callId: "fusion-a", stage: "fusion", lane: "architect", role: "architect", model: "claude-agent-sdk/claude-fable-5", thinking: "xhigh", tools: ["read"], attempt: 1 }],
  ["lane-stream", { callId: "fusion-a", state: "thinking", preview: "mapping constraints and failure modes" }],
  ["lane-spawn", { callId: "fusion-b", stage: "fusion", lane: "builder", role: "builder", model: "openai-codex/gpt-5.6-sol", thinking: "xhigh", tools: ["read"], attempt: 1 }],
  ["lane-tool", { callId: "fusion-b", phase: "start", label: "read package.json" }],
  ["reduce-start", { stage: "fusion", role: "planner" }],
]);

function escapeXml(value) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function renderSvg(snapshot, width, title, subtitle, mode = "full") {
  const deck = new MissionDeck(theme);
  deck.setSnapshot(snapshot);
  deck.setMode(mode);
  const lines = deck.render(width);
  const charWidth = 8.35;
  const lineHeight = 19;
  const paddingX = 24;
  const headerHeight = 48;
  const svgWidth = Math.ceil(width * charWidth + paddingX * 2);
  const svgHeight = headerHeight + lines.length * lineHeight + 24;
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

await mkdir(outputDir, { recursive: true });
await Promise.all([
  writeFile(resolve(outputDir, "mission-deck-coordinate.svg"), renderSvg(coordinate, 160, "KOR Mission Deck — /coordinate", "Representative wide-terminal render generated by the production MissionDeck component.")),
  writeFile(resolve(outputDir, "mission-deck-fusion.svg"), renderSvg(fusion, 160, "KOR Mission Deck — /fusion", "Representative split-lane fusion render generated by the production MissionDeck component.")),
  writeFile(resolve(outputDir, "mission-deck-compact.svg"), renderSvg(coordinate, 80, "KOR Mission Deck — compact mode", "Representative compact render generated by the production MissionDeck component.", "compact")),
]);

Date.now = originalNow;
console.log(`Generated Mission Deck README screenshots in ${outputDir}`);
