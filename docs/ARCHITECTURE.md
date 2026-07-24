# Architecture

## One bootstrap, one kernel

`package.json` exports only `extensions/kor-pi.ts`. It registers profile flags and delegates command/tool registration to `extensions/commands.ts`. Every command constructs the same `FusionKernel` from one frozen `resolveRunProfile` result. Internal module separation does not create extra extension entry points.

Only `extensions/kernel/index.ts` imports process-child APIs. It owns clean-room Pi invocation, provider restoration, physical concurrency, call budgets, timeout/cancellation, process groups, lane/reducer calls, one-writer locking, immutable gates, artifacts, usage, and provenance. Command adapters compose kernel primitives; they do not create reducers, judges, provider sessions, gate loops, or model children directly.

## Role, lane, topology

- **Role:** scout, planner, builder, reviewer, security-reviewer, documenter. A prompt/capability contract with no model identity.
- **Lane:** ARCHITECT or BUILDER from the frozen profile.
- **Topology:** trusted package control flow: `fused-read`, `gated-write`, `fused-review`, or `fused-documentation`.

Judgment uses AND semantics: both independent workers must complete (with complementary per-lane briefs), then a fresh read-only reducer receives anonymized, order-randomized artifacts and must emit a structured fusion header. Worker transcripts are not shared before reduction. Reducer family alternates per run and is pinned to the non-authoring family for review narratives. A failed worker is retried exactly once; verdict-bearing stages then fail closed. After a green gate, cross-family claim verification can force additional corrections before reviews.

## Kernel primitives

- `createRun`: freezes profile/trust/tools, creates private artifacts, budget, and `events.jsonl`.
- `runLane`: one clean-room physical call with enforced lane, tools, timeout, usage, and cancellation.
- `runPair`: concurrent independent ARCHITECT/BUILDER calls with complementary per-lane briefs and retry-once semantics.
- `reducePair` and `fusePair`: anonymized, order-randomized reduction with structured fusion header and re-attributed provenance; reducer family alternates per run (non-authoring pin for review narratives).
- `verifyClaims`: parent-extracted writer CLAIM lines checked by an ARCHITECT-family read-only verifier; REFUTED forces correction.
- `runReviewPair`: strict lane contracts, parent-computed non-downgrading envelope, explanatory reducer.
- `runGatedWrite`: ARCHITECT gate design, immutable RED baseline, one BUILDER writer, seeded corrections with learnings, unchanged gate re-runs.
- `runFusedDocumentation`: two assessments, fresh plan reduction, one BUILDER-lane documentation writer, final gate.
- `finalize`: summary totals from the `calls.jsonl` ledger plus durable `report.md`.

`maxParallel` counts physical children; `maxWorkflowCalls` reserves every model call before launch. Budget exhaustion fails before an excess call starts. A run uses one process cancellation tree. On POSIX, timeout, Escape, shutdown, explicit abort, and normal lane/process completion terminate the process group so descendants and grandchildren cannot survive a finished child. Windows receives best-effort direct-child termination; use OS isolation when descendant containment is required there.

## Topologies

### Fused read

Scout/planner workers share the role contract and read-only tools, but receive complementary per-lane briefs (scout: breadth vs depth; planner: author → red-team → revise). The anonymized reducer preserves consensus, divergences, lane-only claims, discarded claims, evidence, and uncertainty via a structured fusion header.

### Gated write

ARCHITECT designs executable acceptance criteria before mutation. Parent code writes, hashes, seals mode-0400 gate bytes and proves baseline RED. Only the BUILDER lane gets write/edit. Gate failures re-enter the same run-scoped writer session with a seeded prompt (request, plan, `builder/learnings.md`, failure). After a green gate, `verifyClaims` can force additional corrections. Every correction reruns a digest-verified private snapshot of the same gate.

### Fused review

Both lanes inspect independently under complementary adversarial/fidelity briefs and emit strict JSON with non-empty observed evidence and residual-risk assessment. Parent code unions findings and required fixes into an authoritative envelope (both lane verdicts retained). Either FAIL, any BLOCKER/HIGH, any unresolved required fix, or missing evidence/residual risk makes the envelope FAIL. Reducer prose cannot downgrade it.

### Fused documentation

Both lanes assess the verified state read-only. A fresh reducer creates the plan. One BUILDER-lane documenter writes; production gate and repository validation run afterward.

## Command composition

`/opinion` = pair without reducer. `/fusion` = neutral dual-lane briefs + anonymized reducer. `/auto-validate` = fused planner + gated write + claim verification. Focused commands execute their role topology. `/parallel` runs read-only logical cells under physical limits. `/debate` fuses each position (linear handoffs + truncated summary) and a pair-plus-reducer judge. `/coordinate` composes complementary scout, generator-critic planner, optional plan-file checkpoint (`--plan-only` / `--from-plan`), gated writing with seeded corrections, claim verification, changeset-scoped dual reviews, bounded corrections, fused documentation, and durable `report.md`. `/kor-replay` re-renders a finished run's report from artifacts. `/team` provides deterministic composition help and never asks the host model to improvise ordering.

Raw host chat remains the selected Pi host model and is not automatically fused.

## Mission Deck event bus — view over truth

The kernel is the sole emitter of typed `KorEvent` transitions. `extensions/tui/events.ts` provides a synchronous, fault-isolated subscription bus; no command adapter or renderer emits execution facts. `run-start`, stage, lane, reducer, gate, envelope, writer, budget, cancellation, and completion events all carry a run ID, timestamp, and monotonic sequence.

The child JSONL parser consumes `message_update`, tool execution lifecycle, `message_end`, and `agent_settled`. Text/thinking deltas provide redacted proof-of-life but never change usage. Usage is counted once from final assistant messages and reconciled to `calls.jsonl` at completion.

`extensions/tui/deck.ts` is a pure reducer and renderer over events. It owns no process, session, route, gate, or artifact operation. It installs a coalesced live widget in TUI mode, while `footer.ts` installs a profile-forward footer and `panels.ts` renders durable command-family results. Layout is responsive at 70/100/140-column tiers; completed/waiting cells collapse while active cells remain detailed. A renderer exception is isolated by the event bus and cannot stop kernel execution.

Mission Deck is registered unconditionally by `extensions/kor-pi.ts`. `/kor-ui full|compact|off` changes presentation only. Headless text uses safe line logs and JSON/RPC remain TUI-free. Deck 2.0 surfaces include model-first lane cards, semantic activity trails, fusion receipts, stage timeline duration/cost, per-family footer costs, both-lane envelope verdicts, and a Ctrl+K focus overlay. Tab changes active-cell focus; Escape is still owned by the single command AbortController, preserving whole-tree cancellation.

## Artifacts

Each run directory includes route/config snapshots, manifest, `calls.jsonl`, `events.jsonl`, role lane files, reducer output, provenance, `report.md`, and `summary.json`. Builder stages also record `learnings.md`, claim verification artifacts, and parent-computed changesets. Workspace plan checkpoints land at `.kor/plan-<runid>.md` by default (`planOutputDir`). Run directories are 0700; normal files 0600; gates 0400. `routes.json` names exactly two lane models and six topologies plus the selected UI mode and reducer order/family mapping. Complete stored output is not truncated with the UI. Mission Deck never writes artifacts or persists streamed thinking; it only renders redacted event previews.
