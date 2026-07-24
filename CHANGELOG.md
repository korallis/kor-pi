# Changelog

## Unreleased — Fusion intelligence + Mission Deck 2.0

- Replaced identical dual prompts with complementary lane briefs; planner is author → red-team → revise; scout is breadth vs depth.
- Anonymized, order-randomized reduction with structured fusion headers, disagreement-aware thinking, and non-authoring reducer pin for review narratives.
- Seeded writer corrections with `builder/learnings.md`, best-effort writer session persistence, cross-family `verifyClaims`, and code-computed changeset-scoped reviews.
- Added plan-file checkpoints (`/coordinate --plan-only` / `--from-plan`), neutral `/fusion` worker brief, durable `events.jsonl` + `report.md`, and `/kor-replay`.
- Mission Deck 2.0: model-first lane cards, semantic activity trails, fusion receipts, stage timeline with duration/cost, focus overlay (`Ctrl+K`), per-family footer costs, and both-lane envelope verdicts.

## Unreleased — Mission Deck

- Added the default-on KOR Mission Deck with a profile-forward footer, responsive pipeline rail/live cells, durable command-family panels, full/compact/off modes, tab focus, and headless line-log degradation.
- Added a typed, fault-isolated kernel event bus covering lane streaming/tools, reducers, sealed gates, review envelopes, writer rounds, budgets, retries, cancellation, and completion.
- Upgraded the kernel JSONL parser for live `message_update` and tool-execution telemetry while preserving single-count usage accounting.
- Added preview secret redaction, 250 ms render coalescing, active-only elapsed timers, width/monochrome snapshots, property checks, fake JSONL fixtures, and leak/fault tests.
- Documented the Deck architecture, configuration, testing, lifecycle, and artifact boundary.
- Hardened artifact writes against symlink targets/parents, bounded child output and JSONL lines, and stopped disclosing the private sealed-gate path to writers.
- Made review success require concrete evidence and residual-risk assessment, and replaced the source-regex coordinate completion check with an executable fail-closed matrix.
- Migrated dependency management and release commands from npm to a frozen `bun.lock`; `bun run test` remains the full validation gate, and packed installs now ship/fail-check the behavioral suite instead of accepting zero tests.

## 3.0.1 — 2026-07-24

- Corrected shipped provider routing to match the active Pi registry: SOTA now uses `claude-agent-sdk/claude-fable-5`, and workhorse uses `xai/grok-4.5` with Terra.
- Updated validation, regression tests, evidence metadata, installation requirements, and routing documentation.

## 3.0.0 — 2026-07-24

- **Breaking routing/config change:** replaced version-1 role-owned models with version-2 whole-pair `sota` and `workhorse` profiles.
- Added Fable 5/Sol SOTA and Sonnet 5/Terra workhorse pairs, plus a validated Grok 4.5/Terra global workhorse override.
- Replaced three extension entry points with one bootstrap and one kernel owning all physical model children, cancellation, budgets, gates, artifacts, and provenance.
- Converted all six focused roles to fusion-native extension handlers with trusted topologies.
- Added fresh attributed reducers, retry-once/fail-closed pair execution, and non-downgrading correctness/security envelopes.
- Re-composed `/parallel`, `/debate`, and `/coordinate` from shared kernel primitives; preserved one-writer immutable-gate action.
- Added `/kor-profile`, startup/environment profile selection, strict thinking ceilings, explicit v1 migration, profile-aware doctor output, and version-3 docs/tests/live evidence.
- Removed exported focused prompt-template collisions and role/model routing.

## 2.0.0 — 2026-07-23

- Replaced prompt-only `/coordinate`, `/parallel`, and `/debate` with deterministic extension-owned workflows.
- Added a shared route/process/artifact runtime with clean-room children, process-tree cancellation, sane timeout limits, and structured review contracts.
- Unified fusion ARCHITECT/BUILDER defaults with trusted planner/builder routes while preserving explicit fusion overrides.
- Hardened config with strict schema validation, opt-in project trust, and capability ceilings that reject tool escalation.
- Removed shell access from scout/planner and routed security review cross-family to GPT-5.6 Sol.
- Added immutable coordinate gates, bounded corrections, independent reviews, documentation-last semantics, and `/tmp/kor-pi-*` run artifacts.
- Added behavioral tests, integrated artifact evidence, portable installation/removal, exact Pi dependency pins, and corrected security/configuration documentation.
- Hardened release review findings: process-tree Escape/session cancellation across command families, strict fail-closed review semantics, SHA-256 sealed gate snapshots, gate-harness error attribution, collision-resistant private fusion sessions, complete debate artifact handoffs, and non-bypassable project confirmation.

## 1.0.0 — 2026-07-23

- Added six reusable agents: scout, planner, builder, reviewer, documenter, and security-reviewer.
- Added per-role model, thinking, tool, concurrency, and timeout configuration with global/project overrides.
- Added isolated single, parallel, and chain subagent execution based on Pi 0.81.1's official example.
- Added `/coordinate`, `/team`, `/parallel`, `/debate`, and focused role commands.
- Integrated the complete fusion-harness command set with current Pi imports and Claude Agent SDK clean-room loading.
- Added diagnostics, interactive config editing, package documentation, static validation, RPC smoke tests, and live E2E evidence.
