import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_DIR_NAME, getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";

export type AgentScope = "user" | "project" | "both";
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

export interface RoleRoute {
  model?: string;
  thinking?: ThinkingLevel;
  tools?: string[];
}

export interface KorConfig {
  version: number;
  maxParallel: number;
  timeoutSeconds: number;
  maxCorrections: number;
  roles: Record<string, RoleRoute>;
}

export interface AgentConfig {
  name: string;
  description: string;
  tools?: string[];
  model?: string;
  thinking?: ThinkingLevel;
  systemPrompt: string;
  source: "user" | "project";
  filePath: string;
}

export interface AgentDiscoveryResult {
  agents: AgentConfig[];
  projectAgentsDir: string | null;
  projectConfigPath: string | null;
  projectConfigLoaded: boolean;
  config: KorConfig;
  configPaths: string[];
}

export interface ConfigLoadOptions {
  /** Project config is repository-controlled and must only be enabled after explicit trust/approval. */
  allowProjectConfig?: boolean;
}

export interface DiscoveryOptions extends ConfigLoadOptions {}

const EXT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PACKAGE_ROOT = path.resolve(EXT_DIR, "../..");
const PACKAGE_AGENTS_DIR = path.join(PACKAGE_ROOT, "agents");
export const DEFAULT_CONFIG_PATH = path.join(PACKAGE_ROOT, "config", "defaults.json");

export const KOR_ROLE_NAMES = [
  "scout",
  "planner",
  "builder",
  "reviewer",
  "documenter",
  "security-reviewer",
] as const;

const ROLE_NAMES = new Set<string>(KOR_ROLE_NAMES);
const THINKING_LEVELS = new Set<ThinkingLevel>(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
const ALLOWED_TOOLS = new Set(["read", "write", "edit", "bash", "grep", "find", "ls"]);
const TOP_LEVEL_FIELDS = new Set(["version", "maxParallel", "timeoutSeconds", "maxCorrections", "roles"]);
const ROUTE_FIELDS = new Set(["model", "thinking", "tools"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isDirectory(candidate: string): boolean {
  try {
    return fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

function findNearest(cwd: string, relative: string): string | null {
  let current = path.resolve(cwd);
  while (true) {
    const candidate = path.join(current, relative);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function findProjectConfigPath(cwd: string): string | null {
  return findNearest(cwd, path.join(CONFIG_DIR_NAME, "kor-pi.json"));
}

function rejectUnknownFields(value: Record<string, unknown>, allowed: Set<string>, label: string): void {
  const unknown = Object.keys(value).filter((key) => !allowed.has(key));
  if (unknown.length > 0) throw new Error(`${label} has unknown field(s): ${unknown.join(", ")}`);
}

/** Strict runtime schema validation. Partial overrides may omit fields but may not invent them. */
export function validateConfig(raw: unknown, filePath: string, partial = true): Partial<KorConfig> {
  if (!isRecord(raw)) throw new Error(`kor-pi config must be an object: ${filePath}`);
  rejectUnknownFields(raw, TOP_LEVEL_FIELDS, `kor-pi config ${filePath}`);

  if (!partial || raw.version !== undefined) {
    if (raw.version !== 1) throw new Error(`kor-pi config version must be 1: ${filePath}`);
  }
  if (!partial || raw.maxParallel !== undefined) {
    if (!Number.isInteger(raw.maxParallel) || Number(raw.maxParallel) < 1 || Number(raw.maxParallel) > 8) {
      throw new Error(`maxParallel must be an integer from 1 to 8: ${filePath}`);
    }
  }
  if (!partial || raw.timeoutSeconds !== undefined) {
    if (!Number.isInteger(raw.timeoutSeconds) || Number(raw.timeoutSeconds) < 60 || Number(raw.timeoutSeconds) > 7200) {
      throw new Error(`timeoutSeconds must be an integer from 60 to 7200: ${filePath}`);
    }
  }
  if (!partial || raw.maxCorrections !== undefined) {
    if (!Number.isInteger(raw.maxCorrections) || Number(raw.maxCorrections) < 0 || Number(raw.maxCorrections) > 5) {
      throw new Error(`maxCorrections must be an integer from 0 to 5: ${filePath}`);
    }
  }

  if (!partial && !isRecord(raw.roles)) throw new Error(`roles must be an object: ${filePath}`);
  if (raw.roles !== undefined) {
    if (!isRecord(raw.roles)) throw new Error(`roles must be an object: ${filePath}`);
    for (const [name, route] of Object.entries(raw.roles)) {
      if (!ROLE_NAMES.has(name)) throw new Error(`unknown kor-pi role '${name}': ${filePath}`);
      if (!isRecord(route)) throw new Error(`roles.${name} must be an object: ${filePath}`);
      rejectUnknownFields(route, ROUTE_FIELDS, `roles.${name}`);
      if (route.model !== undefined && (typeof route.model !== "string" || !/^[^/\s]+\/.+/.test(route.model))) {
        throw new Error(`roles.${name}.model must use provider/model syntax: ${filePath}`);
      }
      if (route.thinking !== undefined && !THINKING_LEVELS.has(route.thinking as ThinkingLevel)) {
        throw new Error(`roles.${name}.thinking is invalid: ${filePath}`);
      }
      if (route.tools !== undefined) {
        if (!Array.isArray(route.tools) || route.tools.length === 0 || route.tools.some((tool) => typeof tool !== "string" || !ALLOWED_TOOLS.has(tool))) {
          throw new Error(`roles.${name}.tools must be a non-empty supported tool array: ${filePath}`);
        }
        if (new Set(route.tools).size !== route.tools.length) throw new Error(`roles.${name}.tools contains duplicates: ${filePath}`);
      }
    }
  }
  return raw as Partial<KorConfig>;
}

function loadJson(filePath: string, partial: boolean): Partial<KorConfig> {
  if (!fs.existsSync(filePath)) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`invalid JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
  return validateConfig(parsed, filePath, partial);
}

export function assertToolSubset(role: string, requested: string[] | undefined, ceiling: string[] | undefined, source: string): void {
  if (!requested) return;
  const allowed = new Set(ceiling ?? []);
  const escalation = requested.filter((tool) => !allowed.has(tool));
  if (escalation.length > 0) {
    throw new Error(`capability escalation rejected for ${role} in ${source}: ${escalation.join(", ")} exceeds the role tool ceiling`);
  }
}

export function intersectTools(requested: string[] | undefined, ceiling: string[] | undefined): string[] | undefined {
  if (!requested) return ceiling ? [...ceiling] : undefined;
  if (!ceiling) return [];
  const requestedSet = new Set(requested);
  return ceiling.filter((tool) => requestedSet.has(tool));
}

export function mergeConfig(
  base: KorConfig,
  override: Partial<KorConfig>,
  ceiling: KorConfig = base,
  source = "config override",
): KorConfig {
  const mergedRoles: Record<string, RoleRoute> = { ...base.roles };
  for (const [name, route] of Object.entries(override.roles ?? {})) {
    assertToolSubset(name, route.tools, ceiling.roles[name]?.tools, source);
    mergedRoles[name] = { ...(mergedRoles[name] ?? {}), ...route };
  }
  return {
    version: override.version ?? base.version,
    maxParallel: override.maxParallel ?? base.maxParallel,
    timeoutSeconds: override.timeoutSeconds ?? base.timeoutSeconds,
    maxCorrections: override.maxCorrections ?? base.maxCorrections,
    roles: mergedRoles,
  };
}

export function loadKorConfig(cwd: string, options: ConfigLoadOptions = {}): {
  config: KorConfig;
  paths: string[];
  projectConfigPath: string | null;
  projectConfigLoaded: boolean;
} {
  const globalPath = path.join(getAgentDir(), "kor-pi.json");
  const projectConfigPath = findProjectConfigPath(cwd);
  const defaults = loadJson(DEFAULT_CONFIG_PATH, false) as KorConfig;
  let config = mergeConfig(defaults, loadJson(globalPath, true), defaults, globalPath);
  const paths = [DEFAULT_CONFIG_PATH];
  if (fs.existsSync(globalPath)) paths.push(globalPath);

  const projectConfigLoaded = Boolean(projectConfigPath && options.allowProjectConfig);
  if (projectConfigPath && options.allowProjectConfig) {
    config = mergeConfig(config, loadJson(projectConfigPath, true), defaults, projectConfigPath);
    paths.push(projectConfigPath);
  }
  return { config, paths, projectConfigPath, projectConfigLoaded };
}

function loadAgentsFromDir(dir: string, source: "user" | "project"): AgentConfig[] {
  if (!isDirectory(dir)) return [];
  const agents: AgentConfig[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.name.endsWith(".md") || (!entry.isFile() && !entry.isSymbolicLink())) continue;
    const filePath = path.join(dir, entry.name);
    let content: string;
    try {
      content = fs.readFileSync(filePath, "utf8");
    } catch {
      continue;
    }
    const { frontmatter, body } = parseFrontmatter<Record<string, string>>(content);
    if (!frontmatter.name || !frontmatter.description) continue;
    const tools = frontmatter.tools?.split(",").map((tool) => tool.trim()).filter(Boolean);
    if (tools?.some((tool) => !ALLOWED_TOOLS.has(tool))) throw new Error(`unsupported tool in ${filePath}`);
    agents.push({
      name: frontmatter.name,
      description: frontmatter.description,
      tools: tools?.length ? tools : undefined,
      model: frontmatter.model,
      thinking: frontmatter.thinking as ThinkingLevel | undefined,
      systemPrompt: body.trim(),
      source,
      filePath,
    });
  }
  return agents;
}

function findNearestProjectAgentsDir(cwd: string): string | null {
  const candidate = findNearest(cwd, path.join(CONFIG_DIR_NAME, "agents"));
  return candidate && isDirectory(candidate) ? candidate : null;
}

function applyRoute(agent: AgentConfig, route: RoleRoute | undefined): AgentConfig {
  if (!route) return agent;
  // Intersect rather than union: routing may reduce a definition's capabilities, never add tools.
  const tools = intersectTools(route.tools, agent.tools);
  if (!tools || tools.length === 0) {
    throw new Error(`agent '${agent.name}' resolves to an empty tool set; its definition and route ceiling do not overlap`);
  }
  return { ...agent, model: route.model ?? agent.model, thinking: route.thinking ?? agent.thinking, tools };
}

export function discoverAgents(cwd: string, scope: AgentScope, options: DiscoveryOptions = {}): AgentDiscoveryResult {
  const userDir = path.join(getAgentDir(), "agents");
  const projectAgentsDir = findNearestProjectAgentsDir(cwd);
  const loaded = loadKorConfig(cwd, options);

  const allPackageAgents = loadAgentsFromDir(PACKAGE_AGENTS_DIR, "user");
  const packageCeilings = new Map(allPackageAgents.map((agent) => [agent.name, agent.tools]));
  const packageAgents = scope === "project" ? [] : allPackageAgents;
  const userAgents = scope === "project" ? [] : loadAgentsFromDir(userDir, "user");
  const projectAgents = scope === "user" || !projectAgentsDir ? [] : loadAgentsFromDir(projectAgentsDir, "project");
  const agentMap = new Map<string, AgentConfig>();

  for (const agent of packageAgents) agentMap.set(agent.name, agent);
  for (const agent of userAgents) agentMap.set(agent.name, agent);
  for (const agent of projectAgents) {
    if (!ROLE_NAMES.has(agent.name)) throw new Error(`unknown project agent '${agent.name}' is not part of the six-role team`);
    const ceiling = packageCeilings.get(agent.name);
    assertToolSubset(agent.name, agent.tools, ceiling, agent.filePath);
    agentMap.set(agent.name, { ...agent, tools: intersectTools(agent.tools, ceiling) });
  }

  const agents = Array.from(agentMap.values()).map((agent) => applyRoute(agent, loaded.config.roles[agent.name]));
  return {
    agents,
    projectAgentsDir,
    projectConfigPath: loaded.projectConfigPath,
    projectConfigLoaded: loaded.projectConfigLoaded,
    config: loaded.config,
    configPaths: loaded.paths,
  };
}

export function formatAgentList(agents: AgentConfig[], maxItems: number): { text: string; remaining: number } {
  if (agents.length === 0) return { text: "none", remaining: 0 };
  const listed = agents.slice(0, maxItems);
  return {
    text: listed.map((agent) => `${agent.name} (${agent.source}): ${agent.description}`).join("; "),
    remaining: agents.length - listed.length,
  };
}
