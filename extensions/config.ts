import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_DIR_NAME, getAgentDir, parseFrontmatter } from "@earendil-works/pi-coding-agent";

export type ProfileName = "sota" | "workhorse";
export type LaneName = "architect" | "builder";
export type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
export type Topology = "fused-read" | "gated-write" | "fused-review" | "fused-documentation";
export type AgentScope = "user" | "project" | "both";

export interface LaneConfig { model: string; thinking: ThinkingLevel; }
export interface ProfileConfig { architect: LaneConfig; builder: LaneConfig; }
export interface RoleThinking { architect?: ThinkingLevel; builder?: ThinkingLevel; reducer?: ThinkingLevel; verifier?: ThinkingLevel; }
export interface RoleOverride { tools?: string[]; thinking?: RoleThinking; }
export interface KorConfig {
  version: 2;
  activeProfile: ProfileName;
  maxParallel: number;
  maxWorkflowCalls: number;
  timeoutSeconds: number;
  maxCorrections: number;
  planOutputDir?: string;
  profiles: Record<ProfileName, ProfileConfig>;
  roles: Partial<Record<RoleName, RoleOverride>>;
  providerFamilies?: Record<string, string>;
}
export interface LaneBriefs { architect: string; builder: string; }
export interface AgentConfig {
  name: RoleName;
  description: string;
  topology: Topology;
  tools: string[];
  systemPrompt: string;
  briefs: LaneBriefs;
  source: "package" | "project";
  filePath: string;
}
export interface ResolvedProfile {
  name: ProfileName;
  selectionSource: string;
  architect: LaneConfig & { family: string; source: string };
  builder: LaneConfig & { family: string; source: string };
  config: KorConfig;
  configPaths: string[];
  warnings: string[];
}
export interface ResolveOptions {
  sessionProfile?: ProfileName;
  startupProfile?: ProfileName;
  architectModel?: string;
  builderModel?: string;
  architectThinking?: ThinkingLevel;
  builderThinking?: ThinkingLevel;
  allowProjectConfig?: boolean;
  projectTrusted?: boolean;
}

export const ROLE_NAMES = ["scout", "planner", "builder", "reviewer", "security-reviewer", "documenter"] as const;
export type RoleName = (typeof ROLE_NAMES)[number];
export const PROFILE_NAMES = ["sota", "workhorse"] as const;
export const THINKING_LEVELS: ThinkingLevel[] = ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
export const ALLOWED_TOOLS = ["read", "write", "edit", "bash", "grep", "find", "ls"] as const;
export const PROVIDER_FAMILIES: Record<string, string> = {
  "claude-bridge": "anthropic",
  "claude-agent-sdk": "anthropic",
  anthropic: "anthropic",
  "openai-codex": "openai",
  openai: "openai",
  xai: "xai",
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_CONFIG_PATH = path.join(ROOT, "config", "defaults.json");
export const PACKAGE_AGENTS_DIR = path.join(ROOT, "agents");
const ROLE_SET = new Set<string>(ROLE_NAMES);
const PROFILE_SET = new Set<string>(PROFILE_NAMES);
const TOOL_SET = new Set<string>(ALLOWED_TOOLS);
const THINKING_SET = new Set<string>(THINKING_LEVELS);
const TOP_LEVEL = new Set(["version", "activeProfile", "maxParallel", "maxWorkflowCalls", "timeoutSeconds", "maxCorrections", "planOutputDir", "profiles", "roles", "providerFamilies"]);
const ROLE_FIELDS = new Set(["tools", "thinking"]);
const LANE_FIELDS = new Set(["model", "thinking"]);
const THINKING_FIELDS = new Set(["architect", "builder", "reducer", "verifier"]);

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
function unknownFields(value: Record<string, unknown>, allowed: Set<string>, label: string): void {
  const unknown = Object.keys(value).filter((key) => !allowed.has(key));
  if (unknown.length) throw new Error(`${label} has unknown field(s): ${unknown.join(", ")}`);
}
function bounded(value: unknown, min: number, max: number, label: string, required: boolean): void {
  if (value === undefined && !required) return;
  if (!Number.isInteger(value) || Number(value) < min || Number(value) > max) throw new Error(`${label} must be an integer from ${min} to ${max}`);
}
function validateThinking(value: unknown, label: string): asserts value is ThinkingLevel {
  if (typeof value !== "string" || !THINKING_SET.has(value)) throw new Error(`${label} is invalid`);
}
function validateModel(model: unknown, label: string): asserts model is string {
  if (typeof model !== "string" || !/^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._:-]*$/i.test(model)) throw new Error(`${label} must use provider/model syntax`);
}
export function thinkingCeiling(model: string): ThinkingLevel {
  return model === "xai/grok-4.5" ? "high" : "max";
}
function validateLane(value: unknown, label: string, partial: boolean): void {
  if (!record(value)) throw new Error(`${label} must be an object`);
  unknownFields(value, LANE_FIELDS, label);
  if (!partial || value.model !== undefined) validateModel(value.model, `${label}.model`);
  if (!partial || value.thinking !== undefined) validateThinking(value.thinking, `${label}.thinking`);
  if (typeof value.model === "string" && typeof value.thinking === "string") {
    const ceiling = thinkingCeiling(value.model);
    if (THINKING_LEVELS.indexOf(value.thinking as ThinkingLevel) > THINKING_LEVELS.indexOf(ceiling)) {
      throw new Error(`${label}.thinking exceeds model thinking ceiling ${ceiling} for ${value.model}`);
    }
  }
}

export function validateConfig(raw: unknown, source: string, options: { partial?: boolean; project?: boolean } = {}): Partial<KorConfig> {
  const partial = options.partial ?? true;
  if (!record(raw)) throw new Error(`kor-pi config must be an object: ${source}`);
  unknownFields(raw, TOP_LEVEL, `kor-pi config ${source}`);
  if (raw.version === 1) throw new Error(`kor-pi config version 1 is invalid; run /kor-config --migrate (see docs/fusionspec.md): ${source}`);
  if ((!partial || raw.version !== undefined) && raw.version !== 2) throw new Error(`kor-pi config version must be 2: ${source}`);
  if ((!partial || raw.activeProfile !== undefined) && !PROFILE_SET.has(String(raw.activeProfile))) throw new Error(`activeProfile must be sota or workhorse: ${source}`);
  bounded(raw.maxParallel, 1, 8, "maxParallel", !partial);
  bounded(raw.maxWorkflowCalls, 8, 256, "maxWorkflowCalls", !partial);
  bounded(raw.timeoutSeconds, 60, 7200, "timeoutSeconds", !partial);
  bounded(raw.maxCorrections, 0, 5, "maxCorrections", !partial);
  if (raw.planOutputDir !== undefined) {
    if (typeof raw.planOutputDir !== "string" || !raw.planOutputDir.trim() || path.isAbsolute(raw.planOutputDir) || raw.planOutputDir.split(/[\\/]/).includes("..")) {
      throw new Error(`planOutputDir must be a relative path without '..': ${source}`);
    }
  }

  if (options.project && raw.profiles !== undefined) throw new Error(`project config cannot redefine profile models: ${source}`);
  if (options.project && raw.providerFamilies !== undefined) throw new Error(`project config cannot redefine provider families: ${source}`);
  if (!partial && !record(raw.profiles)) throw new Error(`profiles must be an object: ${source}`);
  if (raw.profiles !== undefined) {
    if (!record(raw.profiles)) throw new Error(`profiles must be an object: ${source}`);
    for (const [name, profile] of Object.entries(raw.profiles)) {
      if (!PROFILE_SET.has(name)) throw new Error(`unknown profile '${name}': ${source}`);
      if (!record(profile)) throw new Error(`profiles.${name} must be an object`);
      unknownFields(profile, new Set(["architect", "builder"]), `profiles.${name}`);
      if (!partial && (profile.architect === undefined || profile.builder === undefined)) throw new Error(`profiles.${name} must contain both lanes`);
      if (profile.architect !== undefined) validateLane(profile.architect, `profiles.${name}.architect`, partial);
      if (profile.builder !== undefined) validateLane(profile.builder, `profiles.${name}.builder`, partial);
    }
    if (!partial && (Object.keys(raw.profiles).length !== 2 || !PROFILE_NAMES.every((name) => name in (raw.profiles as object)))) {
      throw new Error(`defaults must define exactly profiles {sota, workhorse}`);
    }
  }
  if (!partial && !record(raw.roles)) throw new Error(`roles must be an object: ${source}`);
  if (raw.roles !== undefined) {
    if (!record(raw.roles)) throw new Error(`roles must be an object: ${source}`);
    for (const [name, role] of Object.entries(raw.roles)) {
      if (!ROLE_SET.has(name)) throw new Error(`unknown kor-pi role '${name}': ${source}`);
      if (!record(role)) throw new Error(`roles.${name} must be an object`);
      if ("model" in role) throw new Error(`roles.${name}.model is forbidden in version 2; models belong to profiles`);
      unknownFields(role, ROLE_FIELDS, `roles.${name}`);
      if (role.tools !== undefined) {
        if (!Array.isArray(role.tools) || role.tools.length === 0 || role.tools.some((tool) => typeof tool !== "string" || !TOOL_SET.has(tool))) throw new Error(`roles.${name}.tools must be a non-empty supported tool array`);
        if (new Set(role.tools).size !== role.tools.length) throw new Error(`roles.${name}.tools contains duplicates`);
      }
      if (role.thinking !== undefined) {
        if (!record(role.thinking)) throw new Error(`roles.${name}.thinking must be an object`);
        unknownFields(role.thinking, THINKING_FIELDS, `roles.${name}.thinking`);
        for (const [lane, level] of Object.entries(role.thinking)) validateThinking(level, `roles.${name}.thinking.${lane}`);
      }
    }
  }
  if (raw.providerFamilies !== undefined) {
    if (!record(raw.providerFamilies) || Object.entries(raw.providerFamilies).some(([provider, family]) => !/^[a-z0-9._-]+$/i.test(provider) || typeof family !== "string" || !/^[a-z0-9._-]+$/i.test(family))) {
      throw new Error(`providerFamilies must map provider identifiers to family identifiers`);
    }
  }
  return raw as Partial<KorConfig>;
}

function readJson(file: string, options: { partial: boolean; project?: boolean }): Partial<KorConfig> {
  if (!fs.existsSync(file)) return {};
  let parsed: unknown;
  try { parsed = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) { throw new Error(`invalid JSON in ${file}: ${error instanceof Error ? error.message : String(error)}`); }
  return validateConfig(parsed, file, options);
}
function clone<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
export function assertToolSubset(role: string, requested: string[] | undefined, ceiling: string[], source: string): void {
  if (!requested) return;
  const allowed = new Set(ceiling);
  const escalation = requested.filter((tool) => !allowed.has(tool));
  if (escalation.length) throw new Error(`capability escalation rejected for ${role} in ${source}: ${escalation.join(", ")} exceeds the role tool ceiling`);
}
export function intersectTools(requested: string[] | undefined, ceiling: string[]): string[] {
  if (!requested) return [...ceiling];
  const selected = new Set(requested);
  return ceiling.filter((tool) => selected.has(tool));
}

export function mergeConfig(base: KorConfig, override: Partial<KorConfig>, options: { source?: string; project?: boolean } = {}): KorConfig {
  const source = options.source ?? "config override";
  const next = clone(base);
  for (const key of ["activeProfile", "maxParallel", "maxWorkflowCalls", "timeoutSeconds", "maxCorrections", "planOutputDir"] as const) {
    if (override[key] !== undefined) {
      if (key === "activeProfile") next.activeProfile = override.activeProfile as ProfileName;
      else if (key === "maxParallel") next.maxParallel = override.maxParallel as number;
      else if (key === "maxWorkflowCalls") next.maxWorkflowCalls = override.maxWorkflowCalls as number;
      else if (key === "timeoutSeconds") next.timeoutSeconds = override.timeoutSeconds as number;
      else if (key === "maxCorrections") next.maxCorrections = override.maxCorrections as number;
      else next.planOutputDir = override.planOutputDir;
    }
  }
  if (override.profiles) {
    for (const name of PROFILE_NAMES) {
      const incoming = override.profiles[name];
      if (!incoming) continue;
      next.profiles[name] = {
        architect: { ...next.profiles[name].architect, ...(incoming.architect ?? {}) },
        builder: { ...next.profiles[name].builder, ...(incoming.builder ?? {}) },
      };
    }
  }
  if (override.roles) {
    for (const [name, role] of Object.entries(override.roles) as [RoleName, RoleOverride][]) {
      next.roles[name] = { ...(next.roles[name] ?? {}), ...role, thinking: { ...(next.roles[name]?.thinking ?? {}), ...(role.thinking ?? {}) } };
    }
  }
  if (override.providerFamilies && !options.project) next.providerFamilies = { ...(next.providerFamilies ?? {}), ...override.providerFamilies };
  validateEffectiveConfig(next, source, options.project ? "project" : "user");
  return next;
}

function nearest(cwd: string, relative: string): string | null {
  let here = path.resolve(cwd);
  while (true) {
    const candidate = path.join(here, relative);
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(here);
    if (parent === here) return null;
    here = parent;
  }
}
export function findProjectConfigPath(cwd: string): string | null { return nearest(cwd, path.join(CONFIG_DIR_NAME, "kor-pi.json")); }

export function validateEffectiveConfig(config: KorConfig, source: string, trust: "package" | "user" | "project" = "package"): string[] {
  validateConfig(config, source, { partial: false });
  const families = { ...PROVIDER_FAMILIES, ...(config.providerFamilies ?? {}) };
  const warnings: string[] = [];
  for (const name of PROFILE_NAMES) {
    const profile = config.profiles[name];
    validateLane(profile.architect, `${name}.architect`, false);
    validateLane(profile.builder, `${name}.builder`, false);
    if (profile.architect.model === profile.builder.model) throw new Error(`${name} profile has identical lane identities`);
    const af = families[profile.architect.model.split("/")[0]];
    const bf = families[profile.builder.model.split("/")[0]];
    if (!af || !bf) throw new Error(`${name} profile has unknown provider family mapping`);
    if (af === bf) {
      if (trust === "user") warnings.push(`${name} profile uses same-family lanes (${af}); fusion independence is reduced`);
      else throw new Error(`${name} profile must use cross-family lanes`);
    }
  }
  return warnings;
}

export function loadKorConfig(cwd: string, options: { allowProjectConfig?: boolean; projectTrusted?: boolean } = {}): { config: KorConfig; paths: string[]; projectConfigPath: string | null; projectConfigLoaded: boolean; warnings: string[] } {
  const defaults = readJson(DEFAULT_CONFIG_PATH, { partial: false }) as KorConfig;
  validateEffectiveConfig(defaults, DEFAULT_CONFIG_PATH, "package");
  const globalPath = path.join(getAgentDir(), "kor-pi.json");
  let config = defaults;
  const paths = [DEFAULT_CONFIG_PATH];
  const warnings: string[] = [];
  if (fs.existsSync(globalPath)) {
    const global = readJson(globalPath, { partial: true });
    config = mergeConfig(config, global, { source: globalPath });
    warnings.push(...validateEffectiveConfig(config, globalPath, "user"));
    paths.push(globalPath);
  }
  const projectConfigPath = findProjectConfigPath(cwd);
  const approved = Boolean(projectConfigPath && options.allowProjectConfig && options.projectTrusted);
  if (projectConfigPath && options.allowProjectConfig && !options.projectTrusted) throw new Error(`project config requires explicit Pi project trust: ${projectConfigPath}`);
  if (approved && projectConfigPath) {
    const project = readJson(projectConfigPath, { partial: true, project: true });
    config = mergeConfig(config, project, { source: projectConfigPath, project: true });
    paths.push(projectConfigPath);
  }
  return { config, paths, projectConfigPath, projectConfigLoaded: approved, warnings };
}

export function resolveRunProfile(cwd: string, options: ResolveOptions = {}): ResolvedProfile {
  const loaded = loadKorConfig(cwd, { allowProjectConfig: options.allowProjectConfig, projectTrusted: options.projectTrusted });
  const env = process.env.KOR_PI_PROFILE;
  if (env && !PROFILE_SET.has(env)) throw new Error(`KOR_PI_PROFILE must be sota or workhorse`);
  if (options.startupProfile && !PROFILE_SET.has(options.startupProfile)) throw new Error(`--kor-profile must be sota or workhorse`);
  if (options.sessionProfile && !PROFILE_SET.has(options.sessionProfile)) throw new Error(`session profile must be sota or workhorse`);
  const name = options.sessionProfile ?? options.startupProfile ?? (env as ProfileName | undefined) ?? loaded.config.activeProfile;
  const selectionSource = options.sessionProfile ? "session /kor-profile" : options.startupProfile ? "startup --kor-profile" : env ? "KOR_PI_PROFILE" : loaded.config.activeProfile !== "sota" ? "trusted config" : "package default";
  const profile = clone(loaded.config.profiles[name]);
  if (options.architectModel) profile.architect.model = options.architectModel;
  if (options.builderModel) profile.builder.model = options.builderModel;
  if (options.architectThinking) profile.architect.thinking = options.architectThinking;
  if (options.builderThinking) profile.builder.thinking = options.builderThinking;
  const families = { ...PROVIDER_FAMILIES, ...(loaded.config.providerFamilies ?? {}) };
  validateModel(profile.architect.model, "architect model");
  validateModel(profile.builder.model, "builder model");
  if (profile.architect.model === profile.builder.model) throw new Error(`resolved profile has identical model lanes`);
  const af = families[profile.architect.model.split("/")[0]];
  const bf = families[profile.builder.model.split("/")[0]];
  if (!af || !bf) throw new Error(`resolved profile uses an unknown provider family`);
  const warnings = [...loaded.warnings];
  if (af === bf) warnings.push(`explicit trusted override resolved same-family lanes (${af})`);
  for (const [lane, value] of Object.entries(profile) as [LaneName, LaneConfig][]) {
    if (THINKING_LEVELS.indexOf(value.thinking) > THINKING_LEVELS.indexOf(thinkingCeiling(value.model))) throw new Error(`${lane} thinking exceeds model thinking ceiling for ${value.model}`);
  }
  return {
    name, selectionSource,
    architect: { ...profile.architect, family: af, source: options.architectModel ? "startup flag" : `profile ${name}` },
    builder: { ...profile.builder, family: bf, source: options.builderModel ? "startup flag" : `profile ${name}` },
    config: loaded.config, configPaths: loaded.paths, warnings,
  };
}

function parseLaneBriefs(body: string, role: string): { systemPrompt: string; briefs: LaneBriefs } {
  const architectMatch = body.match(/##\s*Lane brief:\s*architect\s*\n([\s\S]*?)(?=\n##\s*Lane brief:|\s*$)/i);
  const builderMatch = body.match(/##\s*Lane brief:\s*builder\s*\n([\s\S]*?)(?=\n##\s*Lane brief:|\s*$)/i);
  const systemPrompt = body
    .replace(/##\s*Lane brief:\s*architect\s*\n[\s\S]*?(?=\n##\s*Lane brief:|\s*$)/i, "")
    .replace(/##\s*Lane brief:\s*builder\s*\n[\s\S]*?(?=\n##\s*Lane brief:|\s*$)/i, "")
    .trim();
  const briefs: LaneBriefs = {
    architect: (architectMatch?.[1] ?? `Execute the ${role} role with an ARCHITECT-family lens.`).trim(),
    builder: (builderMatch?.[1] ?? `Execute the ${role} role with a BUILDER-family lens.`).trim(),
  };
  return { systemPrompt, briefs };
}

function loadAgentFile(file: string, source: "package" | "project"): AgentConfig {
  const text = fs.readFileSync(file, "utf8");
  const { frontmatter, body } = parseFrontmatter<Record<string, string>>(text);
  if (!ROLE_SET.has(frontmatter.name)) throw new Error(`unknown role in ${file}`);
  if (!frontmatter.description || !frontmatter.topology) throw new Error(`agent needs description and topology: ${file}`);
  const forbidden = frontmatter as Record<string, string>;
  if (forbidden.model || forbidden.thinking) throw new Error(`agent frontmatter cannot own model/thinking: ${file}`);
  const topology = frontmatter.topology as Topology;
  if (!["fused-read", "gated-write", "fused-review", "fused-documentation"].includes(topology)) throw new Error(`invalid topology in ${file}`);
  const tools = frontmatter.tools?.split(",").map((item) => item.trim()).filter(Boolean) ?? [];
  if (!tools.length || tools.some((tool) => !TOOL_SET.has(tool))) throw new Error(`invalid tools in ${file}`);
  const { systemPrompt, briefs } = parseLaneBriefs(body, frontmatter.name);
  return { name: frontmatter.name as RoleName, description: frontmatter.description, topology, tools, systemPrompt, briefs, source, filePath: file };
}

/** Neutral dual-lane brief for `/fusion` (not a seventh role contract). */
export function loadWorkerBrief(): string {
  const file = path.join(PACKAGE_AGENTS_DIR, "worker.md");
  if (!fs.existsSync(file)) {
    return "You are a neutral fusion worker. Answer the task directly with evidence. Do not force a plan-shaped response.";
  }
  const text = fs.readFileSync(file, "utf8");
  const { body } = parseFrontmatter<Record<string, string>>(text);
  return body.trim();
}
export function discoverAgents(cwd: string, scope: AgentScope = "user", options: { allowProjectConfig?: boolean; projectTrusted?: boolean } = {}): { agents: AgentConfig[]; config: KorConfig; configPaths: string[]; projectConfigPath: string | null; projectConfigLoaded: boolean } {
  const packageAgents = ROLE_NAMES.map((name) => loadAgentFile(path.join(PACKAGE_AGENTS_DIR, `${name}.md`), "package"));
  const map = new Map<RoleName, AgentConfig>(packageAgents.map((agent) => [agent.name, agent]));
  if (scope !== "user") {
    const projectDir = nearest(cwd, path.join(CONFIG_DIR_NAME, "agents"));
    if (projectDir && options.projectTrusted) {
      for (const name of ROLE_NAMES) {
        const file = path.join(projectDir, `${name}.md`);
        if (!fs.existsSync(file)) continue;
        const project = loadAgentFile(file, "project");
        const ceiling = map.get(name) as AgentConfig;
        assertToolSubset(name, project.tools, ceiling.tools, file);
        map.set(name, { ...project, tools: intersectTools(project.tools, ceiling.tools) });
      }
    }
  }
  const loaded = loadKorConfig(cwd, options);
  const agents = [...map.values()].map((agent) => {
    const override = loaded.config.roles[agent.name];
    assertToolSubset(agent.name, override?.tools, packageAgents.find((item) => item.name === agent.name)?.tools ?? [], "resolved role config");
    return { ...agent, tools: intersectTools(override?.tools, agent.tools) };
  });
  return { agents, config: loaded.config, configPaths: loaded.paths, projectConfigPath: loaded.projectConfigPath, projectConfigLoaded: loaded.projectConfigLoaded };
}

export function migrateV1(raw: unknown): { config: KorConfig; discarded: string[] } {
  if (!record(raw) || raw.version !== 1 || !record(raw.roles)) throw new Error(`migration requires a valid version 1 object`);
  const defaults = readJson(DEFAULT_CONFIG_PATH, { partial: false }) as KorConfig;
  const next = clone(defaults);
  const discarded: string[] = [];
  const oldRoles = raw.roles as Record<string, any>;
  if (oldRoles.planner?.model) next.profiles.sota.architect.model = oldRoles.planner.model;
  if (oldRoles.planner?.thinking) next.profiles.sota.architect.thinking = oldRoles.planner.thinking;
  if (oldRoles.builder?.model) next.profiles.sota.builder.model = oldRoles.builder.model;
  if (oldRoles.builder?.thinking) next.profiles.sota.builder.thinking = oldRoles.builder.thinking;
  for (const name of ROLE_NAMES) {
    if (Array.isArray(oldRoles[name]?.tools)) next.roles[name] = { tools: oldRoles[name].tools };
    if (oldRoles[name]?.model && name !== "planner" && name !== "builder") discarded.push(`roles.${name}.model`);
  }
  validateEffectiveConfig(next, "migration preview", "user");
  return { config: next, discarded };
}
