# Configuration — schema version 2

kor-pi has two whole-pair profiles. Profiles select compute; roles remain model-free contracts.

## Defaults

```json
{
  "version": 2,
  "activeProfile": "sota",
  "maxParallel": 4,
  "maxWorkflowCalls": 64,
  "timeoutSeconds": 3600,
  "maxCorrections": 2,
  "planOutputDir": ".kor",
  "profiles": {
    "sota": {
      "architect": { "model": "claude-agent-sdk/claude-fable-5", "thinking": "xhigh" },
      "builder": { "model": "openai-codex/gpt-5.6-sol", "thinking": "xhigh" }
    },
    "workhorse": {
      "architect": { "model": "xai/grok-4.5", "thinking": "high" },
      "builder": { "model": "openai-codex/gpt-5.6-terra", "thinking": "high" }
    }
  },
  "roles": {
    "scout": { "thinking": { "architect": "medium", "builder": "medium", "reducer": "medium" } },
    "planner": { "thinking": { "reducer": "medium" } },
    "builder": { "thinking": { "verifier": "medium", "reducer": "medium" } },
    "reviewer": { "thinking": { "reducer": "medium" } },
    "security-reviewer": { "thinking": { "reducer": "medium" } },
    "documenter": { "thinking": { "reducer": "medium" } }
  }
}
```

`planOutputDir` is a relative workspace path for human plan checkpoints (default `.kor`). Role thinking may tune `architect`, `builder`, `reducer`, and `verifier` only — never models. Missing reducer/verifier thinking defaults to `medium`. Authoritative package defaults are `config/defaults.json`.

Profile names are fixed. A profile must define both lanes with valid `provider/model` identities. Identical lanes are invalid. Shipped/project pairs must be cross-family. A known same-family explicit user override is accepted only with a prominent warning. There is no automatic model fallback.

## Grok workhorse profile

The shipped workhorse profile uses `xai/grok-4.5` with `openai-codex/gpt-5.6-terra`. The registry ceiling for Grok 4.5 is `high`; `xhigh` is rejected before a child starts. Workhorse remains one of exactly two profiles and is never selected automatically after a SOTA failure.

## Selection precedence

Profile selection, highest first:

1. Current-session `/kor-profile`
2. Startup `--kor-profile`
3. `KOR_PI_PROFILE`
4. Approved project `activeProfile`
5. Global `activeProfile`
6. Package `activeProfile` (`sota`)

Pair values after profile selection, highest first:

1. Session `/thinking` override (thinking only)
2. Startup `--architect`, `--builder`, `--architect-thinking`, `--builder-thinking`
3. Trusted global selected-profile values
4. Package selected-profile values

A run freezes its selected profile before the first child. Switching `/kor-profile` affects future runs and is rejected while a run is active. The source and effective pair are written to `routes.json`.

## Role reductions

Agent Markdown defines trusted capability ceilings and topology. Optional role config may only reduce tools or tune thinking:

```json
{
  "version": 2,
  "roles": {
    "scout": {
      "tools": ["read", "grep", "find", "ls"],
      "thinking": { "architect": "medium", "builder": "medium", "reducer": "high" }
    }
  }
}
```

`roles.*.model` is an error. Config cannot select topology, reducer, writer, lane, solo mode, or fusion-off behavior. Tool values must be a subset of package frontmatter. Unknown fields, tools, roles, profiles, thinking levels, malformed models, bad bounds, missing lanes, unknown families, and capability escalation fail closed.

## Provider families

Built-in mappings:

- `claude-bridge`, `claude-agent-sdk`, `anthropic` → `anthropic`
- `openai-codex`, `openai` → `openai`
- `xai` → `xai`

Trusted global config may map a custom proxy. Project config cannot alter family mappings.

## Project trust

Project `.pi/kor-pi.json` is ignored under normal user scope. After Pi project trust and explicit approval, it can select `activeProfile`, reduce role tools, and lower thinking. It cannot define `profiles`, provider families, model identities, topology, writer/reducer lanes, or fusion semantics. Headless project resources require user-set `KOR_PI_APPROVE_PROJECT_RESOURCES=1`.

## Migration

Version 1 fails closed with an actionable `/kor-config --migrate` message. Migration is explicit and previewed. It maps old planner/builder routes to SOTA lanes, preserves valid role tool reductions, lists discarded scout/reviewer/security/documenter models, creates a mode-0600 timestamped backup, validates family diversity, and atomically replaces the global file after confirmation. Project migration still requires project trust. Restore the backup to roll back.

`/kor-config` validates before an atomic mode-0600 write. `/kor-routes` shows one pair and six topologies. `/kor-doctor` reports active-profile failures as errors and inactive-profile availability problems as warnings.

## Mission Deck presentation

Mission Deck is enabled by default and requires no package or project flag. Presentation is session-local and never changes route, trust, budget, gate, or artifact semantics:

```text
/kor-ui             # show current mode
/kor-ui full        # pipeline rail, live cells, and footer (default)
/kor-ui compact     # pipeline rail and footer only
/kor-ui off         # disable widget; use safe line logs where applicable
```

The selected mode is included in each run's frozen `routes.json` UI field. TUI components are installed only when Pi reports `ctx.mode === "tui"`. Headless text uses line logs on stderr; JSON and RPC do not receive terminal widgets. Preview redaction is mandatory in every mode, and streamed thinking/text is not persisted by the Deck. Presentation details (model-first cards, fusion receipts, Ctrl+K overlay, per-family footer costs) are documented in the README Mission Deck section; none of them are configuration keys.

Responsive layout is automatic: wide cell grid at 140 columns, one detailed cell plus compact roster at 100–139, stacked cells at 70–99, and a condensed active-lane view below 70. There is no configuration that permits TUI code to spawn children or write artifacts.
