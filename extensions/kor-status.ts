import * as fs from "node:fs";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { DEFAULT_CONFIG_PATH, discoverAgents, loadKorConfig, mergeConfig, validateConfig, type KorConfig } from "./team/agents.ts";

function routeLines(cwd: string): string[] {
  const { config, paths } = loadKorConfig(cwd);
  const lines = Object.entries(config.roles).map(([role, route]) =>
    `${role.padEnd(18)} ${route.model ?? "(session model)"}  thinking=${route.thinking ?? "default"}`,
  );
  return [
    `kor-pi routes (parallel=${config.maxParallel}, timeout=${config.timeoutSeconds}s)`,
    ...lines,
    "",
    `Loaded config: ${paths.join(" -> ")}`,
  ];
}

export default function korStatus(pi: ExtensionAPI) {
  pi.registerCommand("kor", {
    description: "Show kor-pi agents, workflows, and configuration commands",
    handler: async (_args, ctx) => {
      ctx.ui.notify([
        "kor-pi: six-agent coding team",
        "Workflows: /coordinate /team /parallel /debate",
        "Roles: /scout /plan /build /review /security /document",
        "Fusion: /fusion /opinion /auto-validate /system-prompt",
        "Config: /kor-routes /kor-config /kor-doctor",
      ].join("\n"), "info");
    },
  });

  pi.registerCommand("kor-routes", {
    description: "Show resolved per-agent model and thinking routes",
    handler: async (_args, ctx) => {
      try {
        ctx.ui.notify(routeLines(ctx.cwd).join("\n"), "info");
      } catch (error) {
        ctx.ui.notify(`kor-pi config error: ${error instanceof Error ? error.message : String(error)}`, "error");
      }
    },
  });

  pi.registerCommand("kor-config", {
    description: "Edit the global kor-pi model-routing override",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") {
        ctx.ui.notify("/kor-config requires interactive TUI mode", "error");
        return;
      }
      const configPath = path.join(getAgentDir(), "kor-pi.json");
      const fallback = JSON.stringify({ version: 1, roles: { builder: { model: "openai-codex/gpt-5.6-sol", thinking: "high" } } }, null, 2);
      const existing = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf8") : `${fallback}\n`;
      const edited = await ctx.ui.editor(`Edit ${configPath}`, existing);
      if (edited === undefined) return;
      try {
        const parsed = JSON.parse(edited) as unknown;
        const override = validateConfig(parsed, configPath, true);
        const defaults = validateConfig(JSON.parse(fs.readFileSync(DEFAULT_CONFIG_PATH, "utf8")), DEFAULT_CONFIG_PATH, false) as KorConfig;
        mergeConfig(defaults, override, defaults, configPath); // rejects tool escalation before saving
        fs.mkdirSync(path.dirname(configPath), { recursive: true });
        const temp = `${configPath}.${process.pid}.tmp`;
        fs.writeFileSync(temp, `${JSON.stringify(parsed, null, 2)}\n`, { mode: 0o600 });
        fs.renameSync(temp, configPath);
        loadKorConfig(ctx.cwd);
        ctx.ui.notify(`Saved ${configPath}. Routes apply on the next subagent call.`, "info");
      } catch (error) {
        ctx.ui.notify(`Not saved: ${error instanceof Error ? error.message : String(error)}`, "error");
      }
    },
  });

  pi.registerCommand("kor-doctor", {
    description: "Check kor-pi agents, routes, provider extension, and registered models",
    handler: async (_args, ctx) => {
      const checks: string[] = [];
      try {
        const discovery = discoverAgents(ctx.cwd, "user", { allowProjectConfig: false });
        const required = ["scout", "planner", "builder", "reviewer", "documenter", "security-reviewer"];
        const names = new Set(discovery.agents.map((agent) => agent.name));
        for (const name of required) checks.push(`${names.has(name) ? "PASS" : "FAIL"} agent ${name}`);

        const byName = new Map(discovery.agents.map((agent) => [agent.name, agent]));
        for (const role of ["scout", "planner", "reviewer", "security-reviewer"]) {
          const tools = byName.get(role)?.tools ?? [];
          checks.push(`${!tools.includes("write") && !tools.includes("edit") ? "PASS" : "FAIL"} capability ceiling ${role}: no write/edit`);
        }
        for (const role of ["scout", "planner"]) {
          checks.push(`${!byName.get(role)?.tools?.includes("bash") ? "PASS" : "FAIL"} least privilege ${role}: no bash`);
        }
        checks.push(`PASS strict config schema and escalation validation`);
        checks.push(`${discovery.projectConfigLoaded ? "FAIL" : "PASS"} trust boundary: project config ignored under user scope`);
        if (discovery.projectConfigPath) checks.push(`INFO untrusted project config present but not loaded: ${discovery.projectConfigPath}`);

        for (const [role, route] of Object.entries(discovery.config.roles)) {
          if (!route.model) {
            checks.push(`PASS route ${role}: session model`);
            continue;
          }
          const slash = route.model.indexOf("/");
          const provider = slash > 0 ? route.model.slice(0, slash) : "";
          const modelId = slash > 0 ? route.model.slice(slash + 1) : route.model;
          const found = provider ? ctx.modelRegistry.find(provider, modelId) : undefined;
          checks.push(`${found ? "PASS" : "FAIL"} route ${role}: ${route.model}`);
        }

        const sdkExtension = path.join(getAgentDir(), "npm", "node_modules", "claude-agent-sdk-pi", "index.ts");
        const needsClaudeSdk = Object.values(discovery.config.roles).some((route) => route.model?.startsWith("claude-agent-sdk/"));
        checks.push(`${!needsClaudeSdk || fs.existsSync(sdkExtension) ? "PASS" : "FAIL"} Claude SDK provider extension${needsClaudeSdk ? "" : " (not required by resolved routes)"}`);
        checks.push(`INFO trusted config: ${discovery.configPaths.join(" -> ")}`);
      } catch (error) {
        checks.push(`FAIL ${error instanceof Error ? error.message : String(error)}`);
      }
      ctx.ui.notify(checks.join("\n"), checks.some((line) => line.startsWith("FAIL")) ? "error" : "info");
    },
  });
}
