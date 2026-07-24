import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const roles = ["scout", "planner", "builder", "reviewer", "security-reviewer", "documenter"];
let failures = 0;
function check(name, condition, detail = "") {
  if (condition) console.log(`[CHECK] ${name} PASS${detail ? ` — ${detail}` : ""}`);
  else { failures++; console.log(`[CHECK] ${name} FAIL${detail ? ` — ${detail}` : ""}`); }
}
function text(relative) { return fs.readFileSync(path.join(root, relative), "utf8"); }
function frontmatter(relative) {
  const match = text(relative).match(/^---\n([\s\S]*?)\n---/); if (!match) throw new Error(`missing frontmatter: ${relative}`);
  return Object.fromEntries(match[1].split("\n").map((line) => { const at = line.indexOf(":"); return [line.slice(0, at).trim(), line.slice(at + 1).trim()]; }));
}

const pkg = JSON.parse(text("package.json"));
check("package manifest", pkg.name === "kor-pi" && pkg.version === "3.0.1");
check("Bun is the frozen package manager", pkg.packageManager === "bun@1.3.14" && fs.existsSync(path.join(root, "bun.lock")) && pkg.files?.includes("bun.lock") && pkg.files?.includes("tests") && !fs.existsSync(path.join(root, "package-lock.json")) && pkg.scripts?.test?.startsWith("bun run typecheck") && pkg.scripts?.behavioral === "node scripts/run-behavioral-tests.mjs");
const routeEvidence = JSON.parse(text("validation/routes.json"));
const summaryEvidence = JSON.parse(text("validation/summary.json"));
check("evidence version matches package", routeEvidence.korPiVersion === pkg.version && summaryEvidence.korPiVersion === pkg.version);
check("single bootstrap extension", JSON.stringify(pkg.pi?.extensions) === JSON.stringify(["./extensions/kor-pi.ts"]));
check("focused prompt collisions removed", !pkg.pi?.prompts, "focused roles are extension handlers");
const config = JSON.parse(text("config/defaults.json"));
check("schema version 2", config.version === 2 && config.activeProfile === "sota");
check("exactly two profiles", JSON.stringify(Object.keys(config.profiles).sort()) === JSON.stringify(["sota", "workhorse"]));
check("SOTA pair", config.profiles.sota.architect.model === "claude-agent-sdk/claude-fable-5" && config.profiles.sota.builder.model === "openai-codex/gpt-5.6-sol");
check("workhorse pair", config.profiles.workhorse.architect.model === "xai/grok-4.5" && config.profiles.workhorse.builder.model === "openai-codex/gpt-5.6-terra");
check("no role model routing", Object.values(config.roles).every((role) => !Object.hasOwn(role, "model")) && !JSON.stringify(config).toLowerCase().includes("haiku"));
for (const role of roles) {
  const fm = frontmatter(`agents/${role}.md`);
  check(`role ${role}`, Boolean(fm.topology) && !fm.model && !fm.thinking && Boolean(fm.tools));
}
const commandSource = text("extensions/commands.ts");
const registeredCommandSource = `${commandSource}\n${text("extensions/tui/deck.ts")}`;
for (const name of ["kor-profile","kor-routes","kor-doctor","kor-config","kor-ui","scout","plan","build","review","security","document","parallel","debate","coordinate","team","opinion","fusion","auto-validate","kor-replay"]) {
  check(`command /${name}`, registeredCommandSource.includes(`registerCommand("${name}"`) || registeredCommandSource.includes(`command("${name}"`) || registeredCommandSource.includes(`focused("${name}"`));
}
const extensionFiles = [];
function walk(dir) { for (const item of fs.readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, item.name); if (item.isDirectory()) walk(full); else if (/\.(ts|js|mjs)$/.test(item.name)) extensionFiles.push(full); } }
walk(path.join(root, "extensions"));
const spawners = extensionFiles.filter((file) => /\bspawn\s*\(|child_process/.test(fs.readFileSync(file, "utf8")));
check("kernel owns physical child creation", spawners.length > 0 && spawners.every((file) => file.includes(`${path.sep}kernel${path.sep}`)), spawners.map((file) => path.relative(root, file)).join(", "));
check("profile selection surface", commandSource.includes("KOR_PI_APPROVE_PROJECT_RESOURCES") && text("extensions/config.ts").includes("KOR_PI_PROFILE") && text("extensions/kor-pi.ts").includes("kor-profile"));
check("review envelope and immutable gate", text("extensions/kernel/index.ts").includes("buildReviewEnvelope") && text("extensions/kernel/index.ts").includes("sealArtifact"));
check("security hardening", ["O_NOFOLLOW", "MAX_CAPTURE_BYTES", "review cannot pass without evidence", "coordinateCompletionSatisfied"].every((token) => `${text("extensions/kernel/index.ts")}\n${commandSource}`.includes(token)));
check("artifact provenance contract", ["calls.jsonl", "routes.json", "provenance.json", "summary.json", "events.jsonl", "report.md", "learnings.md"].every((token) => text("extensions/kernel/index.ts").includes(token)));
check("Mission Deck default-on", text("extensions/kor-pi.ts").includes("registerMissionDeck") && ["events.ts", "layout.ts", "deck.ts", "footer.ts", "panels.ts"].every((file) => fs.existsSync(path.join(root, "extensions", "tui", file))));
check("kernel event streaming", text("extensions/kernel/index.ts").includes("message_update") && text("extensions/kernel/index.ts").includes("tool_execution_start") && text("extensions/kernel/index.ts").includes("missionEvents.publish"));
check("complementary briefs and anonymized reduction", text("extensions/kernel/index.ts").includes("parseFusionHeader") && text("extensions/kernel/index.ts").includes("SOURCE A") && text("agents/scout.md").includes("Lane brief: architect"));
check("claim verification and plan checkpoint", text("extensions/kernel/index.ts").includes("verifyClaims") && text("extensions/commands.ts").includes("--plan-only") && text("extensions/commands.ts").includes("kor-replay"));
check("no legacy namespace", extensionFiles.every((file) => !fs.readFileSync(file, "utf8").includes("@mariozechner/")));
check("fusion-native docs", text("README.md").toLowerCase().includes("workhorse") && text("docs/fusionspec.md").includes("Release acceptance criteria"));
check("shipped role thinking defaults", Boolean(config.roles?.scout?.thinking?.reducer) && config.planOutputDir === ".kor");

if (failures) { console.log(`[RESULT] FAIL — ${failures} check(s) failed`); process.exit(1); }
console.log(`[RESULT] PASS — kor-pi 3 fusion-native static contract validated`);
