import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const expectedAgents = ["scout", "planner", "builder", "reviewer", "documenter", "security-reviewer"];
const expectedPrompts = ["coordinate", "team", "parallel", "debate", "scout", "plan", "build", "review", "security", "document"];
let failures = 0;

function check(name, fn) {
  try {
    const detail = fn();
    console.log(`[CHECK] ${name} PASS${detail ? ` — ${detail}` : ""}`);
  } catch (error) {
    failures += 1;
    console.log(`[CHECK] ${name} FAIL — ${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseFrontmatter(filePath) {
  const text = fs.readFileSync(filePath, "utf8");
  const match = text.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  if (!match) throw new Error(`missing frontmatter: ${path.relative(root, filePath)}`);
  const fields = Object.fromEntries(match[1].split("\n").map((line) => {
    const at = line.indexOf(":");
    return at < 0 ? [line.trim(), ""] : [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }));
  return { fields, body: match[2] };
}

check("package manifest", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  if (pkg.name !== "kor-pi") throw new Error("package name must be kor-pi");
  if (pkg.pi?.extensions?.length !== 3) throw new Error("expected three extensions");
  if (!pkg.pi?.prompts || !pkg.pi?.skills) throw new Error("prompts/skills exports missing");
  for (const item of [...pkg.pi.extensions, ...pkg.pi.prompts, ...pkg.pi.skills]) {
    if (!fs.existsSync(path.resolve(root, item))) throw new Error(`missing exported resource ${item}`);
  }
  return `v${pkg.version}`;
});

check("six specialist agents", () => {
  const files = fs.readdirSync(path.join(root, "agents")).filter((name) => name.endsWith(".md"));
  const names = files.map((name) => parseFrontmatter(path.join(root, "agents", name)).fields.name).sort();
  if (JSON.stringify(names) !== JSON.stringify([...expectedAgents].sort())) throw new Error(`found ${names.join(", ")}`);
  for (const file of files) {
    const { fields, body } = parseFrontmatter(path.join(root, "agents", file));
    if (!fields.description || !fields.tools || body.trim().length < 400) throw new Error(`${file} is incomplete`);
  }
  return names.join(", ");
});

check("least-privilege role boundaries", () => {
  for (const name of ["scout", "planner", "reviewer", "security-reviewer"]) {
    const tools = parseFrontmatter(path.join(root, "agents", `${name}.md`)).fields.tools.split(",");
    if (tools.includes("write") || tools.includes("edit")) throw new Error(`${name} has write tools`);
    if (["scout", "planner"].includes(name) && tools.includes("bash")) throw new Error(`${name} must not have bash`);
    if (["reviewer", "security-reviewer"].includes(name) && !tools.includes("bash")) throw new Error(`${name} needs bash for test execution`);
  }
});

check("per-agent routing config", () => {
  const config = JSON.parse(fs.readFileSync(path.join(root, "config", "defaults.json"), "utf8"));
  if (config.version !== 1 || config.maxParallel < 1 || config.timeoutSeconds < 600 || config.timeoutSeconds > 7200 || config.maxCorrections !== 2) throw new Error("invalid runtime defaults");
  const roles = Object.keys(config.roles).sort();
  if (JSON.stringify(roles) !== JSON.stringify([...expectedAgents].sort())) throw new Error("route roles do not match agents");
  for (const [role, route] of Object.entries(config.roles)) {
    if (!route.model?.includes("/") || !route.thinking || !Array.isArray(route.tools)) throw new Error(`incomplete route ${role}`);
  }
  if (config.roles["security-reviewer"].model !== "openai-codex/gpt-5.6-sol") throw new Error("security reviewer must be cross-family routed");
  return `${roles.length} routes`;
});

check("workflow protocol sources", () => {
  for (const name of expectedPrompts) {
    const file = path.join(root, "prompts", `${name}.md`);
    if (!fs.existsSync(file)) throw new Error(`missing /${name}`);
    const { fields, body } = parseFrontmatter(file);
    if (!fields.description || !body.includes("$ARGUMENTS")) throw new Error(`invalid /${name}`);
  }
  const coordinate = fs.readFileSync(path.join(root, "prompts", "coordinate.md"), "utf8");
  if (!coordinate.includes("INTERNAL REFERENCE") || !coordinate.includes("extension-owned")) throw new Error("deterministic workflow reference is not clearly internal");
  return expectedPrompts.map((name) => `/${name}`).join(" ");
});

check("deterministic workflow handlers", () => {
  const source = fs.readFileSync(path.join(root, "extensions", "team", "workflows.ts"), "utf8");
  for (const command of ["parallel", "debate", "coordinate"]) {
    if (!source.includes(`registerCommand("${command}"`)) throw new Error(`missing extension-owned /${command}`);
  }
  for (const contract of ["PASS WITH NOTES", "correction", "gate.py", "summary.json", "write-capable"]) {
    if (!source.includes(contract)) throw new Error(`missing workflow contract: ${contract}`);
  }
});

check("routing trust and capability ceiling", () => {
  const source = fs.readFileSync(path.join(root, "extensions", "team", "agents.ts"), "utf8");
  for (const contract of ["validateConfig", "capability escalation rejected", "allowProjectConfig", "intersectTools"]) {
    if (!source.includes(contract)) throw new Error(`missing trust contract: ${contract}`);
  }
  const runner = fs.readFileSync(path.join(root, "extensions", "team", "index.ts"), "utf8");
  if (runner.includes("confirmProjectAgents") || !runner.includes("KOR_PI_APPROVE_PROJECT_RESOURCES")) throw new Error("project confirmation is bypassable or headless approval is missing");
});

check("fusion-harness integration", () => {
  const source = fs.readFileSync(path.join(root, "extensions", "fusion-harness", "fusion-harness.ts"), "utf8");
  for (const command of ["fusion", "auto-validate", "opinion", "system-prompt", "thinking", "fh-reset"]) {
    if (!source.includes(`registerCommand("${command}"`)) throw new Error(`missing /${command}`);
  }
  if (!source.includes('"claude-agent-sdk"') || !source.includes("claude-agent-sdk-pi")) throw new Error("Claude SDK clean-room routing missing");
  if (!source.includes("resolveFusionRoutes") || !source.includes("planner route")) throw new Error("fusion does not use shared planner/builder routing");
  for (const contract of ["secureProjectKey", "secureModelKey", "sealArtifact", "runSharedUvGate", "terminateProcessTree"]) {
    if (!source.includes(contract)) throw new Error(`fusion missing shared hardening: ${contract}`);
  }
  if (source.includes("runProc(") || source.includes("gateRepaired")) throw new Error("fusion retains mutable legacy gate execution/repair");
});

check("current Pi package namespace", () => {
  const files = fs.readdirSync(path.join(root, "extensions"), { recursive: true }).filter((name) => String(name).endsWith(".ts"));
  for (const relative of files) {
    const source = fs.readFileSync(path.join(root, "extensions", String(relative)), "utf8");
    if (source.includes("@mariozechner/")) throw new Error(`legacy import in ${relative}`);
  }
});

check("kor-team skill", () => {
  const skill = parseFrontmatter(path.join(root, "skills", "kor-team", "SKILL.md"));
  if (skill.fields.name !== "kor-team" || !skill.fields.description || skill.body.length < 500) throw new Error("skill is incomplete");
});

if (failures > 0) {
  console.log(`[RESULT] FAIL — ${failures} check(s) failed`);
  process.exit(1);
}
console.log("[RESULT] PASS — static package contract validated");
