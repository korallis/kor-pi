import { spawn } from "node:child_process";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensions = [
  path.join(root, "extensions/fusion-harness/fusion-harness.ts"),
  path.join(root, "extensions/team/index.ts"),
  path.join(root, "extensions/kor-status.ts"),
];
const args = ["--mode", "rpc", "--no-session", "--no-extensions", "--no-skills", "--no-context-files"];
for (const extension of extensions) args.push("--extension", extension);
for (const prompt of ["scout", "plan", "build", "review", "security", "document", "team"]) {
  args.push("--prompt-template", path.join(root, "prompts", `${prompt}.md`));
}
args.push("--skill", path.join(root, "skills/kor-team"));

const required = [
  "fusion", "auto-validate", "opinion", "system-prompt", "thinking", "fh-reset",
  "kor", "kor-routes", "kor-config", "kor-doctor",
  "coordinate", "team", "parallel", "debate", "scout", "plan", "build", "review", "security", "document", "skill:kor-team",
];

const child = spawn("pi", args, {
  cwd: root,
  env: { ...process.env, PI_OFFLINE: "1" },
  stdio: ["pipe", "pipe", "pipe"],
});
let stdout = "";
let stderr = "";
let settled = false;

function finish(code, message) {
  if (settled) return;
  settled = true;
  clearTimeout(timer);
  child.kill("SIGTERM");
  console.log(message);
  process.exitCode = code;
}

child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
child.stdout.on("data", (chunk) => {
  stdout += chunk.toString();
  const lines = stdout.split("\n");
  stdout = lines.pop() ?? "";
  for (const line of lines) {
    if (!line.trim()) continue;
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === "extension_error") {
      finish(1, `[CHECK] RPC package load FAIL — ${event.error ?? line}`);
      return;
    }
    if (event.type === "response" && event.command === "get_commands") {
      const names = new Set((event.data?.commands ?? []).map((command) => command.name));
      const missing = required.filter((name) => !names.has(name));
      if (missing.length) finish(1, `[CHECK] RPC package load FAIL — missing ${missing.join(", ")}`);
      else finish(0, `[CHECK] RPC package load PASS — ${required.length} commands/resources discovered`);
      return;
    }
  }
});
child.on("error", (error) => finish(1, `[CHECK] RPC package load FAIL — ${error.message}`));
child.on("close", (code) => {
  if (!settled) finish(1, `[CHECK] RPC package load FAIL — pi exited ${code}; ${stderr.trim()}`);
});
const timer = setTimeout(() => finish(1, `[CHECK] RPC package load FAIL — timed out; ${stderr.trim()}`), 20000);
child.stdin.write(`${JSON.stringify({ type: "get_commands" })}\n`);
