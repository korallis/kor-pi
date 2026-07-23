# kor-pi vs. agreed global workflow plan — fused double-check

> Planning only. This document records the verified implementation review and forward plan. No implementation work is included in this repository yet.

Both reviews independently verified Sol's build against `/tmp/fusion-harness-iK9HMh` and the live `~/kor-pi` repo; every disputed claim was **re-verified against the repo during fusion**. `npm test` passes, nothing was modified during the review.

**Verdict:** kor-pi is a real, working, globally-installed multi-agent MVP (~85% of the agreed design), but `/coordinate`, `/parallel`, and `/debate` are prompt protocols — not the deterministic, fusion-backed orchestration the plan specified — and there are **four must-fix items** before the workflow can be called hardened.

## 1. Correctly implemented

| Requirement | Status | Evidence |
|---|---|---|
| Global Pi package (3 extensions + prompts + skills) | ✅ | `package.json:40-51`; `~/.pi/agent/settings.json` |
| Six roles with per-role model/thinking routing | ✅ | `config/defaults.json`; `extensions/team/index.ts:304-312` |
| Clean-room children (`--no-session --no-skills --no-extensions --no-context-files`) | ✅ | `index.ts:304-307` |
| Config precedence defaults → global → project | ✅ (trust caveat, §2.2) | `agents.ts:86-97` |
| Single/parallel/chain execution + concurrency | ✅ | `index.ts:477-499`, `613-671` |
| Full standalone fusion commands (near-verbatim fork) | ✅ | Only provider remaps + 2 type fixes |
| `/kor-routes`, `/kor-config`, `/kor-doctor` diagnostics | ✅ | `kor-status.ts:34-102`; live doctor passed 6/6 |
| `npm test` | ✅ re-verified | 21 commands/resources via RPC smoke |

## 2. Must-fix items

### 2.1 Two sources of routing truth

Fusion hard-codes `DEFAULT_ARCHITECT` and `DEFAULT_BUILDER` (`fusion-harness.ts:74-75`) and never reads `config/defaults.json`. Overriding `planner` or `builder` in `kor-pi.json` silently does not change `/fusion`, `/opinion`, or `/auto-validate`.

**Fix:** fusion ARCHITECT resolves from `planner`, BUILDER from `builder`; explicit flags remain highest precedence.

### 2.2 Project config crosses the trust boundary

Nearest `.pi/kor-pi.json` is always merged even under user scope, and `applyRoute` (`agents.ts:134-146`) accepts tool overrides. A repository-controlled config can grant `write`/`edit` to read-only roles or swap providers.

**Fix:** agent definitions establish the tool ceiling; routes may reduce capabilities but never add them. Project config requires the same explicit scope and confirmation as project agents. Reject project-controlled routing in headless runs unless explicitly approved.

**Priority:** this is the most severe finding and must be fixed before running kor-pi in arbitrary repositories.

### 2.3 Security-reviewer defeats cross-family review

The security reviewer uses `claude-agent-sdk/claude-opus-4-8`, making five of six agents Anthropic. The agreed design routes this adversarial role to `openai-codex/gpt-5.6-sol`.

**Fix:** configuration-only route change.

### 2.4 Global registration uses a relative path

The global settings contain `packages: ["../../kor-pi"]`.

**Fix:** use the absolute path `/Users/leebarry/kor-pi`, matching `uninstall:global`.

## 3. Central architectural gap

`/coordinate`, `/parallel`, `/debate`, and `/team` are Markdown prompt templates that the host model is asked to follow, not registered extension handlers.

Consequences:

- Builder self-validation replaces the immutable gate.
- Planner output is never fused with a second model.
- Host compliance determines whether all workflow steps happen.
- The correction limit exists only in prose.
- There are no per-run artifacts or tree-wide escape-kill semantics.

**Decision:** accept the prompt-driven version as shipped v1, but make the next release's headline goal replacing it with extension-owned deterministic workflows backed by the same routing, artifacts, and immutable validation core as fusion-harness.

## 4. Forward plan

### Phase 1 — Routing and trust hardening

1. Fix the four must-fix items.
2. Add strict config schema validation.
3. Drop `bash` from scout and planner; enforce restrictions through tools rather than prose.
4. Keep `bash` for reviewer and security reviewer so they can run tests.
5. Lower the default child timeout from 28,800 seconds to 1–2 hours.
6. Extend `/kor-doctor` to validate capability ceilings and trust sources.

**Gate:** a malicious `.pi/kor-pi.json` cannot add `write`, `edit`, or an unapproved provider to a package role.

### Phase 2 — Shared orchestration runtime

Extract shared infrastructure for:

- Child execution
- Route resolution
- Cancellation and timeout handling
- Usage aggregation
- Artifact writing
- Run-scoped sessions
- Structured result contracts

Make `/fusion`, `/opinion`, and `/auto-validate` delegate to this runtime while preserving their current interfaces and UI.

Use unified routing:

- Fusion ARCHITECT resolves from `planner`.
- Fusion BUILDER resolves from `builder`.
- Explicit fusion flags remain highest precedence.

Do not add YAML or tier profiles. JSON already satisfies configurability.

**Gate:** existing fusion command regression tests pass for command registration, routing, artifact layout, failure behavior, and gate execution.

### Phase 3 — Deterministic team commands

Replace prompt-only workflows with extension-owned handlers.

#### `/parallel`

- Parse explicit `--agents`.
- Default to scout, planner, reviewer, and security reviewer.
- Enforce concurrency and task limits.
- Reject overlapping write-capable agents.
- Persist one result per role and an aggregate summary.

#### `/debate`

- Support configurable participants and rounds.
- Run round one in parallel.
- Give round two complete round-one artifact references.
- Use a fresh, read-only judge session with the planner route.
- Fail closed if a participant or judge fails.

#### `/coordinate`

Implement an explicit state machine:

1. Scout reconnaissance.
2. Read-only multi-model planning through fusion.
3. Produce a final fused plan and acceptance criteria.
4. Create the immutable validator gate before builder modification.
5. Builder implements through the auto-validation core.
6. Reviewer and security reviewer run independently in parallel.
7. Failed reviews return structured findings to the builder.
8. Every correction reruns the same gate.
9. Stop after the configured correction cap.
10. Run the documenter only after gate, correctness review, and security review pass.
11. Emit a final structured summary.

**Completion rule:** success requires gate exit `0`, reviewer `PASS` or `PASS WITH NOTES`, security reviewer `PASS` or `PASS WITH NOTES`, and successful documentation when documentation is in scope.

### Phase 4 — Run artifacts

Each workflow creates `/tmp/kor-pi-<run-id>/` containing:

- `request.md`
- `config.json`
- `routes.json`
- `scout.md`
- `planner-a.md`
- `planner-b.md`
- `plan-fused.md`
- `gate.py`
- `gate-baseline.txt`
- `builder-round-N.md`
- `gate-round-N.txt`
- `review.json`
- `security-review.json`
- `documentation.md`
- `summary.json`

Reviewer and security reviewer output uses validated JSON contracts containing verdict, severity-ranked findings, evidence paths and lines, required fixes, and residual risk.

Team runs remain fresh and run-scoped. Do not add persistent cross-run team memory. Standalone fusion retains its model-keyed sessions.

### Phase 5 — Behavioral validation

Add deterministic mocked-child tests for:

- Single, parallel, and chain success/failure
- Timeout and cancellation
- Invalid model and config
- Concurrency bounds
- Project-config confirmation
- Capability-escalation rejection
- Debate ordering and fresh judge behavior
- Coordinate happy path
- Gate failure and correction
- Reviewer failure
- Security failure
- Correction-cap exhaustion
- Documenter skipped on failure
- No concurrent overlapping writers
- Unified team/fusion route precedence

Add opt-in live tests for:

- All six configured models
- One mixed-provider parallel run
- `/debate` on a small decision
- `/coordinate` against a disposable toy repository
- Installation and discovery from an unrelated directory

**Final gate:** `npm test`, package dry-run, global `/kor-doctor`, and toy-repository `/coordinate` all succeed with a complete artifact summary.

### Phase 6 — Documentation and portability cleanup

1. Correct `docs/TESTING.md` from 19 resources to 21.
2. Remove unsupported `--models`, `--rounds`, and `--concurrency` fusion flags from the README.
3. Replace “consensus rounds” with the actual behavior: two parallel answers followed by one fusion pass.
4. Correct `docs/SECURITY.md`: review roles retain `bash`, which is not a sandbox.
5. Clearly distinguish deterministic extension commands from focused prompt templates.
6. Document project-config trust behavior.
7. Replace hard-coded uninstall paths with a portable uninstall script.
8. Prefer `npm ci` when a lockfile is present.
9. Record integrated workflow evidence in `docs/TESTING.md`.

## 5. Accepted deltas and explicit decisions

Keep:

- Pi-native installation
- Official subagent runner
- JSON configuration
- Six role names
- Standalone fusion commands
- Stateless team agents

Do not add:

- A monolithic N-role fork
- YAML tiers
- Symlink installer
- Shell alias
- Persistent team sessions
- `/route` command
- `teams.yaml`

Cosmetic accepted deltas:

- `documenter` spelling
- npm scripts instead of a justfile

Explicitly decide the host model: it is currently `claude-opus-4-8`, not the harness's builder-host convention. This is defensible for a dispatcher host but should be intentional and documented.

## 6. Consensus and divergence record

### Consensus

The architect (`claude-fable-5`) and builder (`gpt-5.6-sol`) independently agreed that:

- The implementation is real and its claims are honest.
- `npm test` passes.
- Team commands are prompt templates.
- Fusion routing is disconnected from team routing.
- Stateless team agents should remain for now.
- JSON is preferable to YAML here.
- No architectural rewrite is required.

### Divergence resolved

1. The architect accepted prompt-driven orchestration for v1; the builder prioritized deterministic orchestration for the next release. These are sequential positions, not conflicting ones.
2. The architect uniquely identified same-family security routing and the relative package path.
3. The builder uniquely identified project-config capability escalation and the documentation defects.
4. Severity is ordered with the trust boundary first because it is the only finding with direct security impact in untrusted repositories.

## 7. Source report

The fused report was originally saved at:

`/tmp/fused-report-claude-fable-5-gpt-5.6-sol.md`
