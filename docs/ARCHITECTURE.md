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

- `createRun`: freezes profile/trust/tools, creates private artifacts and budget.
- `runLane`: one clean-room physical call with enforced lane, tools, timeout, usage, and cancellation.
- `runPair`: concurrent independent ARCHITECT/BUILDER calls with retry-once semantics.
- `reducePair` and `fusePair`: fresh attributed reduction and provenance.
- `runReviewPair`: strict lane contracts, parent-computed non-downgrading envelope, explanatory reducer.
- `runGatedWrite`: ARCHITECT gate design, immutable RED baseline, one BUILDER writer, unchanged gate corrections.
- `runFusedDocumentation`: two assessments, fresh plan reduction, one BUILDER-lane documentation writer, final gate.
- `finalize`: summary totals derived from the `calls.jsonl` ledger.

`maxParallel` counts physical children; `maxWorkflowCalls` reserves every model call before launch. Budget exhaustion fails before an excess call starts. A run uses one process cancellation tree. On POSIX, timeout, Escape, shutdown, explicit abort, and normal lane/process completion terminate the process group so descendants and grandchildren cannot survive a finished child. Windows receives best-effort direct-child termination; use OS isolation when descendant containment is required there.

## Topologies

### Fused read

Scout/planner workers use the same role contract and read-only tools. The reducer preserves consensus, divergences, lane-only claims, discarded claims, evidence, and uncertainty.

### Gated write

ARCHITECT designs executable acceptance criteria before mutation. Parent code writes, hashes, seals mode-0400 gate bytes and proves baseline RED. Only the BUILDER lane gets write/edit. Every correction reruns a digest-verified private snapshot of the same gate.

### Fused review

Both lanes inspect independently and emit strict JSON with non-empty observed evidence and residual-risk assessment. Parent code unions findings and required fixes into an authoritative envelope. Either FAIL, any BLOCKER/HIGH, any unresolved required fix, or missing evidence/residual risk makes the envelope FAIL. Reducer prose cannot downgrade it.

### Fused documentation

Both lanes assess the verified state read-only. A fresh reducer creates the plan. One BUILDER-lane documenter writes; production gate and repository validation run afterward.

## Command composition

`/opinion` = pair without reducer. `/fusion` = pair + reducer. `/auto-validate` = fused planner + gated write. Focused commands execute their role topology. `/parallel` runs read-only logical cells under physical limits. `/debate` fuses each position and a pair-plus-reducer judge. `/coordinate` composes fused scout/planner, gated writing, parallel dual reviews, bounded corrections, and fused documentation. `/team` provides deterministic composition help and never asks the host model to improvise ordering.

Raw host chat remains the selected Pi host model and is not automatically fused.

## Mission Deck event bus — view over truth

The kernel is the sole emitter of typed `KorEvent` transitions. `extensions/tui/events.ts` provides a synchronous, fault-isolated subscription bus; no command adapter or renderer emits execution facts. `run-start`, stage, lane, reducer, gate, envelope, writer, budget, cancellation, and completion events all carry a run ID, timestamp, and monotonic sequence.

The child JSONL parser consumes `message_update`, tool execution lifecycle, `message_end`, and `agent_settled`. Text/thinking deltas provide redacted proof-of-life but never change usage. Usage is counted once from final assistant messages and reconciled to `calls.jsonl` at completion.

`extensions/tui/deck.ts` is a pure reducer and renderer over events. It owns no process, session, route, gate, or artifact operation. It installs a coalesced live widget in TUI mode, while `footer.ts` installs a profile-forward footer and `panels.ts` renders durable command-family results. Layout is responsive at 70/100/140-column tiers; completed/waiting cells collapse while active cells remain detailed. A renderer exception is isolated by the event bus and cannot stop kernel execution.

Mission Deck is registered unconditionally by `extensions/kor-pi.ts`. `/kor-ui full|compact|off` changes presentation only. Headless text uses safe line logs and JSON/RPC remain TUI-free. Tab changes active-cell focus; Escape is still owned by the single command AbortController, preserving whole-tree cancellation.

## Artifacts

Each run directory includes route/config snapshots, manifest, `calls.jsonl`, role lane files, reducer output, provenance, and `summary.json`. Run directories are 0700; normal files 0600; gates 0400. `routes.json` names exactly two lane models and six topologies plus the selected UI mode. Complete stored output is not truncated with the UI. Mission Deck never writes artifacts or persists streamed thinking; it only renders redacted event previews.
