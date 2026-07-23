# Architecture

## Package resources

`package.json` exports three extensions, seven user-facing prompt templates, and the `kor-team` skill.

- `extensions/team/index.ts` provides the typed `subagent` tool and registers deterministic workflows.
- `extensions/team/agents.ts` owns strict config validation, trust-aware discovery, precedence, and capability ceilings.
- `extensions/team/workflows.ts` owns `/parallel`, `/debate`, and `/coordinate` state machines.
- `extensions/shared/runtime.ts` provides shared route resolution, clean-room child execution, process-tree cancellation, timeout handling, bounded concurrency, artifact IO, immutable gate execution, and structured review parsing.
- `extensions/fusion-harness/fusion-harness.ts` retains the two-column standalone fusion UI and immutable validator/correction workflow while resolving its planner/builder models through the shared routing runtime.
- `extensions/kor-status.ts` provides help, trusted route inspection, atomic global config editing, and trust/capability diagnostics.
- Focused files in `prompts/` expose `/scout`, `/plan`, `/build`, `/review`, `/security`, `/document`, and compatibility `/team` protocols.

The `coordinate.md`, `parallel.md`, and `debate.md` files are retained as internal design references. They are deliberately omitted from the package prompt manifest because extension commands own those names and enforce their behavior.

## Shared execution model

Every delegated role invocation starts a fresh `pi --mode json` process. The shared runner:

1. Resolves a trusted role and route.
2. Verifies any tool override is a subset of the agent definition's capability ceiling.
3. Writes the role system prompt to a mode-0600 temporary file.
4. Spawns a process group with `--no-session --no-skills --no-extensions --no-context-files`.
5. Restores only the provider extension required by the selected model.
6. Streams and parses JSON message events, usage, stop reason, and errors.
7. Terminates the process tree on cancellation or timeout.
8. Removes the temporary prompt.

Team invocations are stateless. Artifacts explicitly carry evidence between stages, preventing stale cross-run context. Standalone fusion retains model-and-repository-keyed role sessions because that command family exposes session reset and continuity as an intentional feature. Canonical repository paths and complete provider/model identities receive separate collision-resistant hashes; session parents are mode 0700 and manifests mode 0600.

## Trust and routing

Package/default and global config are trusted inputs. A nearest project `.pi/kor-pi.json` is discovered but not loaded under normal user scope. Project config and project agents require all of:

- Explicit `project` or `both` scope
- Pi project trust
- Interactive confirmation that cannot be bypassed by tool arguments, or the user-set `KOR_PI_APPROVE_PROJECT_RESOURCES=1` environment variable in headless use

Config schema validation rejects unknown fields, unknown roles, malformed models, unsupported thinking values, bad bounds, and unsupported tools. Package role tools are ceilings. Route tools are intersected with agent tools and escalation is rejected before spawn.

Fusion uses the same trusted route registry: ARCHITECT maps to `planner`; BUILDER maps to `builder`; explicit fusion startup flags override both. Standalone `/auto-validate` also delegates gate sealing/snapshot execution and process-tree termination to the shared runtime; post-baseline gate repair is prohibited.

## Deterministic workflow state machines

### Parallel

`request → route snapshot → writer-overlap check → bounded fan-out → per-role artifacts → summary`

Because tasks share one working directory, more than one write-capable participant is rejected rather than relying on prose to prevent collisions.

### Debate

`request → bounded read-only participant rounds → complete transcript handoff → fresh read-only planner-route judge → structured verdict → summary`

Any participant or judge failure closes the run as failed.

### Coordinate

`request → scout → independent read-only plans → fused plan → immutable gate design → RED baseline → builder → gate → parallel correctness/security reviews → bounded correction → documenter → final gate → summary`

The gate is created in the run directory before the builder starts, sealed read-only with a parent-held SHA-256 digest, and never passed to a write-capable validator after that point. Every execution verifies the authoritative bytes and runs a fresh private snapshot. Every correction runs the same gate. `PASS` and `PASS WITH NOTES` are accepted review verdicts only when strict semantic validation confirms evidence, no BLOCKER/HIGH finding, and no unresolved required fix. `FAIL`, malformed JSON, child failure, cap exhaustion, or final gate failure prevents success. Documentation is last and only runs after the gate and both reviews pass.

## Artifacts

Deterministic runs use `/tmp/kor-pi-<run-id>/`. Files are mode 0600 and include request/config/route snapshots, complete stage outputs, immutable gate evidence, validated review JSON, and `summary.json`. Standalone fusion keeps `/tmp/fusion-harness-*` for compatibility.

Artifacts may contain repository snippets or model output. They are intentionally outside Git and must be handled as potentially sensitive. Normal artifacts are mode 0600; sealed authoritative gates are mode 0400 inside mode-0700 run directories.
