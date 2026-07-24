# fusionspec — kor-pi Fusion-Native Multi-Agent Specification

**Status:** Canonical implemented specification (supersedes `FUSION_NATIVE_ROUTING_SPEC.md` and both run-CIaCrf candidates)
**Target:** kor-pi 3.0
**Scope:** Fusion-native orchestration, two configurable compute profiles, routing, safety, artifacts, migration, testing, release acceptance
**Implementation state:** Implemented and release-validated. Evidence is indexed in `docs/TESTING.md`; architecture lives under the single `extensions/kor-pi.ts` bootstrap and `extensions/kernel/`.
**Provenance:** Fused from independent candidates by `claude-fable-5` (ARCHITECT) and `gpt-5.6-sol` (BUILDER); all repository and model-registry claims re-verified before adoption.

---

## 1. Sources reviewed and validation verdict

This specification fuses and supersedes:

1. `/tmp/fusion-harness-CIaCrf/architect.md` — "Fuse judgment. Gate action.": fusion cells for judgment roles, single writer, cost controls.
2. `/tmp/fusion-harness-CIaCrf/builder.md` + `summary.json` — the required Fable/Sol pair and source-harness behavior.
3. `docs/FUSION_NATIVE_ROUTING_SPEC.md` — role/lane/topology separation and one shared kernel.
4. The live kor-pi 2.0 implementation.
5. The source `fusion-harness` launch recipes and the locally registered Pi model inventory.

### 1.1 Pre-implementation defect, revalidated and resolved in 3.0

The fused review established that kor-pi 2.0 was deterministic and hardened but remained primarily a six-way model **router** (OR), not a fusion harness (AND). The following bullets are the historical baseline that version 3 replaces:

- `config/defaults.json:2-66` is schema version 1: a separate model and thinking value under each role (scout/documenter → Haiku, planner/reviewer → Fable, builder/security → Sol).
- `extensions/shared/runtime.ts:114-129` (`resolveFusionRoutes`) derives standalone fusion lanes from the planner and builder role routes — two shared lookups, not fusion-native team roles.
- `extensions/team/workflows.ts:347-449` runs scout, reviews, and documenter as individual routed agents; only planning manually runs two models plus a fuser.
- `extensions/team/index.ts:15,278-486` owns a second direct child-spawn path outside the shared runtime.
- `extensions/fusion-harness/fusion-harness.ts:75-76,896-967` retains fallback model constants and standalone flag/state handling.
- `package.json:43-55` loads three separate extension entry points and exports focused role prompt templates.

A focused `/scout`, `/review`, or `/document` receives one model's context window and blind spots. Changing the role table can silently collapse independent review onto one family. The fix is architectural — separate **role** (contract), **lane** (member of the pair), and **topology** (safe execution pattern) — not another routing table.

### 1.2 Model identities validated against the local Pi registry

| Identity | Status |
|---|---|
| `claude-agent-sdk/claude-fable-5` | Available in the active local Pi registry through the globally installed `claude-agent-sdk-pi` package |
| `claude-bridge` provider routes | Supported only when the optional Claude bridge extension is explicitly installed and loaded; not used by shipped profiles |
| `openai-codex/gpt-5.6-sol`, `openai-codex/gpt-5.6-terra` | Available |
| `xai/grok-4.5` | Available. **Correct identity uses a dot (`grok-4.5`), not a dash.** Registry metadata caps its thinking at `high` (no `xhigh` mapping). |

Shipped profiles use `claude-agent-sdk` for the Anthropic lane because `claude-agent-sdk-pi` is the globally configured provider in the target Pi installation. `claude-bridge` remains an optional supported override. Model availability stays a runtime concern verified by `/kor-doctor`; the schema never assumes a locally observed provider is installed everywhere.

## 2. Final decision

kor-pi is one two-lane fusion system, not six agents selecting six models.

> **Fuse judgment. Gate action. Models are compute lanes; roles are contracts; the kernel is the product.**

- Exactly two active compute lanes: `architect` and `builder`.
- Exactly six specialist role contracts: scout, planner, builder, reviewer, security-reviewer, documenter.
- Exactly two named operating profiles: **`sota`** and **`workhorse`** — configurable, switchable, never changing what the team *is*.
- One canonical fusion kernel used by standalone, focused-role, team, and typed-tool entry points.
- One writer in a shared working tree.
- Fresh reducers over complete, independent worker artifacts, with mandatory attribution.
- Deterministic, non-downgrading review aggregation.
- Immutable gate-first implementation.
- Fail-closed behavior when fusion cannot be completed.

The selected profile changes only model identities and default thinking. It never changes role prompts, tool ceilings, topology, trust, gate behavior, failure semantics, or artifact requirements. Both profiles are fully fusion-native.

## 3. Divergence resolutions (final)

| Topic | Position A | Position B | Resolution |
|---|---|---|---|
| Pair scope | Per-role fusion pairs (run-CIaCrf architect draft) | One global pair; roles are contracts | **One global pair.** Per-role model choice is exactly how same-family drift crept in. Per-role expressiveness survives as trusted *topologies* (package metadata), not model config. |
| Cheap roles | Haiku singles for scout/documenter | Every role fused | **Every role fused.** Cost control moves to the profile switch, applied uniformly — never per-role model demotions. |
| Tiers | "No workhorse/SOTA tiers" (prior draft non-goal) | Named operating options required | **Overridden by the explicit user requirement — precisely.** Per-ROLE tier tables stay banned; whole-pair **profiles** are in (§5). |
| Profile count | Three named presets incl. `workhorse-grok` | Two profiles | **Two profiles.** The requirement is "two options"; Grok 4.5/Terra is the shipped `workhorse` pair (§5.2), not a third profile and never an automatic failover. |
| Grok identity | `grok-4-5` | `grok-4.5` | **`xai/grok-4.5`** — registry-verified. |
| Worker failure | Degrade to survivor, `degraded: true` | Fail closed | **Both, by topology.** Verdict-bearing topologies fail closed after **one kernel-level retry** of the failed worker; comparison-only surfaces (`/opinion`) may render the surviving lane but the command is marked partial/failed, never successful. |
| Cost/solo switch | `fusionRoles: off` / `--solo` | None public | **Rejected.** The public cheap path is `workhorse`. Single-lane execution is an internal diagnostic, never host-facing. A command that promises fusion must not quietly become a single-model result. |
| Workhorse thinking | `high` | `medium` | **`high`.** It is the maximum Grok 4.5 supports, keeps fused judgment trustworthy, and per-role thinking reductions already provide the cheap path for scout/documenter. |
| `/kor-doctor` on inactive profiles | Hard-fail only the active profile's providers | Validate both profiles | **Active = error, inactive = warning.** An unavailable workhorse provider never blocks `sota` users. |
| Configuration format | — | JSON only | **JSON.** No YAML, `teams.yaml`, per-role models, or `/route`. |

## 4. Non-negotiable invariants

1. **AND, not OR:** every successful logical judgment stage derives from both active profile models.
2. **Two lanes only:** every active profile resolves one ARCHITECT and one BUILDER model.
3. **Cross-family independence:** shipped profiles and project-selectable pairs must resolve to different trusted provider families. An identical pair is always a load error; a known same-family pair from an explicit user-trusted override loads with a prominent `/kor-doctor` and run-start warning.
4. **Role/model orthogonality:** role definitions contain no model identity.
5. **One kernel:** all physical model child creation, provider restoration, sessions, cancellation, usage, fusion, gate handling, and artifacts occur in the kernel.
6. **One writer:** at most one child with `write`/`edit` runs against a working tree at any time.
7. **Independent workers:** pair workers cannot read each other's output or transcript before reduction.
8. **Fresh reduction:** reducers and judges receive complete artifacts and never inherit a worker transcript.
9. **Attributed output:** every fused artifact preserves consensus, divergence, retained lane-only claims, discarded claims, and evidence for conflict resolution.
10. **Fail closed:** worker (after one retry), reducer, judge, gate, parser, budget, timeout, or cancellation failure prevents fused success.
11. **No consensus washing:** a reducer cannot erase or downgrade authoritative review findings.
12. **Immutable gate:** the acceptance gate is created before mutation, baseline RED, sealed and digest-checked, then reused unchanged.
13. **Host independence:** deterministic workflow ordering never depends on a host model following a Markdown protocol.
14. **Trust preservation:** repository-controlled config cannot add tools, redefine models, change topology, or bypass explicit project trust.
15. **Profile transparency:** every run snapshots the selected profile, effective pair, override sources, provider families, thinking, tools, and profile-switch source.

## 5. Two configurable compute profiles

### 5.1 Shipped profiles

| Profile | ARCHITECT lane | BUILDER lane | Default thinking | Intended use |
|---|---|---|---|---|
| `sota` | `claude-agent-sdk/claude-fable-5` | `openai-codex/gpt-5.6-sol` | `xhigh` / `xhigh` | Highest-quality planning, implementation, review, release validation |
| `workhorse` | `xai/grok-4.5` | `openai-codex/gpt-5.6-terra` | `high` / `high` | Routine development, iteration speed, lower compute |

Shipped active profile: `sota`. "Workhorse" describes operational intent, not a hard-coded price claim; `/kor-doctor` reports registry metadata and availability without asserting unverified cost figures.

### 5.2 Grok workhorse profile

The shipped `workhorse` pair is `xai/grok-4.5` plus `openai-codex/gpt-5.6-terra`. This remains one of exactly two profiles and is never selected automatically after a SOTA failure: automatic fallback would change provenance and cross-family independence mid-run. The user selects the intended profile before a run. `xai/grok-4.5` supports thinking up to `high` (registry-verified); `xhigh` on that lane is a validation error.

### 5.3 Why profiles, not tiers

A per-role tier table re-introduces per-role model selection — the exact defect being removed. A profile swaps the *entire pair atomically*, preserving every invariant (cross-family, one writer, both-lanes-everywhere, model-keyed sessions) at any price point. `sota` for production judgment and `workhorse` for iteration economics with a distinct Grok/OpenAI cross-family pair.

### 5.4 Configurability contract

- Profile names are fixed to `sota` and `workhorse` in version 2.
- Global user configuration may replace either profile's model and thinking values.
- Trusted startup model flags may temporarily override either lane for all command families.
- Approved project configuration may select one of the two profiles and reduce thinking/tools, but may not redefine profile models or provider-family mappings.
- A profile must always contain both lanes.
- A profile selection is resolved and frozen once at run start; in-flight runs cannot be rerouted.

## 6. Version-2 configuration schema

### 6.1 Package defaults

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
      "builder":   { "model": "openai-codex/gpt-5.6-sol", "thinking": "xhigh" }
    },
    "workhorse": {
      "architect": { "model": "xai/grok-4.5", "thinking": "high" },
      "builder":   { "model": "openai-codex/gpt-5.6-terra", "thinking": "high" }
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

`planOutputDir` is a relative workspace path for human plan checkpoints written by `/coordinate` (default `.kor`). Authoritative shipped defaults live in `config/defaults.json`.

### 6.2 Role overrides

`agents/*.md` remain the canonical prompt and capability ceilings. Optional config under `roles` may only reduce tools or tune per-lane/reducer/verifier thinking:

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

Rules:

- `roles.<name>.model` is always invalid — a schema **error**, not a deprecated alias.
- Role config cannot select a profile, lane, reducer, writer, or topology.
- Role tools are intersected with package ceilings; never add a capability.
- Role thinking keys are only `architect`, `builder`, `reducer`, and `verifier`. Missing lane thinking inherits the selected profile lane thinking; missing reducer/verifier thinking defaults to `medium`.
- Topology metadata is trusted package code/metadata, not routing config.
- Agent frontmatter contains name, description, tool ceiling, and trusted topology identifier — never model or thinking. Role bodies are composed with lane identity and complementary lane briefs at execution time ("You are the ARCHITECT lane executing the SCOUT role…").

### 6.3 Provider-family registry

The package maintains a trusted provider-family map:

- `claude-bridge`, `claude-agent-sdk`, `anthropic` → `anthropic`
- `openai-codex`, `openai` → `openai`
- `xai` → `xai`

A globally trusted user config may add a provider-to-family mapping for a custom proxy. Project config cannot define or change this registry.

### 6.4 Strict validation

The loader rejects: versions other than 2 (after migration enforcement begins), unknown fields or profile names, missing profile lanes, malformed `provider/model` identities, invalid thinking levels (including levels above a model's registry ceiling), identical pair identities, same-family shipped/project pairs, unknown family mappings, invalid bounds, duplicate/unknown tools, tool escalation, role-level model fields, project-level profile model definitions, and mutable topology/writer/reducer fields. All overrides are validated after merge as a complete effective config, not only as partial fragments.

## 7. Selection and precedence

### 7.1 Profile selection precedence (highest first)

1. Current-session `/kor-profile sota|workhorse` override
2. Startup `--kor-profile sota|workhorse`
3. `KOR_PI_PROFILE` environment variable for explicitly headless operation
4. Approved project config `activeProfile`
5. Global `~/.pi/agent/kor-pi.json` `activeProfile`
6. Package default (`sota`)

### 7.2 Pair-value precedence after profile selection (highest first)

1. Session `/thinking` lane override (thinking only)
2. Startup `--architect`, `--builder`, `--architect-thinking`, `--builder-thinking` — explicit lane flags always beat the profile selection
3. Globally configured selected-profile values
4. Package selected-profile values

Approved project config cannot alter model identities. Role thinking overrides apply only to that role after the profile pair resolves.

### 7.3 Commands

- `/kor-profile` displays the current profile, both models, families, thinking, and selection source; `/kor-profile sota|workhorse` switches future runs in the current Pi session only. A switch is rejected while a kor run is active. Unknown profile names fail with the list of valid names.
- `/kor-config` edits persistent global version-2 config.
- `/kor-routes` displays the active profile, the two compute lanes, and six topologies — never six role/model routes.
- `/kor-doctor` validates provider extensions, model availability, family diversity, and trust sources: failures on the **active** profile are errors; failures on the inactive profile are warnings only. It identifies the active profile and shows override/trust sources.
- `/thinking` tunes lane thinking for subsequent runs across standalone and team commands.
- `/kor-replay <run-dir>` re-renders a finished run's mission report from `events.jsonl` + `summary.json` without spawning model children.
- `/coordinate` accepts `--plan-only` (stop after writing a workspace plan) and `--from-plan <file>` (resume from an approved plan, skipping scout).
- No `/route` command exists.

Raw, non-command chat remains a host-model interaction; kor deterministic commands spawn the selected pair independently. A standalone harness adapter may fork a host builder session only when the host's complete provider/model identity exactly equals the effective BUILDER lane; otherwise it uses the dedicated model-keyed builder session.

## 8. One canonical fusion kernel

### 8.1 Package shape

The package exposes one bootstrap extension (e.g. `extensions/kor-pi.ts`) registering flags, status commands, standalone harness adapters, team commands, focused role commands, and the typed tool against one shared resolver/kernel instance. Internal modules stay separated by responsibility — "one extension" does not mean one monolithic file. The current three exported entry points become internal adapters, eliminating duplicate flags, state, command ownership, and routing caches.

### 8.2 Required primitives

| Primitive | Contract |
|---|---|
| `resolveRunProfile` | Resolve and freeze profile, pair, families, thinking, tools, trust sources, and call budget for one run |
| `createRun` | Create private artifacts, manifest, route snapshot, usage ledger, cancellation tree, physical-call budget |
| `runLane` | Execute one role contract on one lane with clean-room flags, provider restoration, enforced tools, timeout, cancellation, session policy, complete artifact output |
| `runPair` | Run independent ARCHITECT and BUILDER workers concurrently, preserving both complete outputs |
| `reducePair` | Run a fresh read-only reducer with anonymized, order-randomized inputs; reducer family alternates per run (pinned to the non-authoring family for review narratives); structured fusion header required |
| `verifyClaims` | Extract writer CLAIM lines in parent code; ARCHITECT-family read-only verifier returns CONFIRMED/REFUTED/UNVERIFIABLE; REFUTED forces correction |
| `fusePair` | Compose `runPair` + `reducePair`; no worker or reducer failure can produce success |
| `runReviewPair` | Parse two independent review contracts, build an authoritative non-downgrading envelope, then produce an attributed fused report |
| `runGatedWrite` | Design and seal a RED gate before mutation, allow one BUILDER writer, rerun the same gate, triage/correct within one bounded budget |
| `runFusedDocumentation` | Pair-assess documentation read-only, reduce to a plan, allow one BUILDER-lane documenter writer, rerun final validation |
| `cancelRun` | Kill all workers, reducers, judges, writers, gates, descendants, grandchildren |

No production module outside the kernel may import `spawn`, invoke `pi`, restore a provider extension, create a reducer, manage a model session, seal a gate, or maintain a child-call budget.

### 8.3 Concurrency, budgets, and retry

- `maxParallel` counts physical model children, not logical roles.
- `maxWorkflowCalls` counts every worker, reducer, judge worker, judge reducer, validator, writer, correction, and triage call. The kernel reserves budget before spawn and fails before exceeding the cap. Local gate executions do not consume model-call budget but are recorded.
- The kernel retries a failed worker **once** (budget-accounted, recorded in `calls.jsonl` and provenance) before failing the stage.
- Reducers start only after both worker artifacts are complete.
- Multiple logical fusion cells may run concurrently only while the global physical bound and tool/writer rules remain satisfied.

## 9. Role topologies

### 9.1 Scout — `fused-read`

1. Both lanes receive the SCOUT contract with `read`, `grep`, `find`, `ls` only, plus complementary per-lane briefs (ARCHITECT = breadth map; BUILDER = depth trace).
2. They inspect independently.
3. A fresh anonymized reducer unions paths, facts, conflicts, unknowns, and evidence and emits a structured fusion header.
4. Absence claims are retained only when their search scope is recorded.

Success requires two worker artifacts, one reducer artifact, and provenance.

### 9.2 Planner — `fused-read`

1. ARCHITECT authors the plan from the request and fused scout evidence.
2. BUILDER red-teams that plan (missing behavior, wrong assumptions, format/API errors, cheaper alternatives).
3. ARCHITECT revises addressing each rebuttal explicitly.
4. A fresh anonymized reducer produces the fused plan used downstream.

Only this fused planner result may feed `/coordinate` (unless `--from-plan` supplies an approved plan file).

### 9.3 Builder — `gated-write`

1. ARCHITECT designs the acceptance gate from the fused plan before mutation.
2. Parent code writes/seals/hashes the gate and proves baseline RED.
3. BUILDER is the only write-capable model child and implements against the shared tree.
4. Parent verifies the digest and reruns the unchanged gate.
5. Gate failures re-enter the same run-scoped BUILDER writer session with a seeded correction prompt: original request, fused plan, parent-maintained `builder/learnings.md`, and the gate failure. Session resume is best-effort; the seeded prompt is the contract.
6. Workflows that compose post-write verification (`/coordinate`, `/auto-validate`) run `verifyClaims` after a green gate: parent code extracts writer CLAIM lines and an ARCHITECT-family verifier confirms or refutes them; REFUTED claims force correction within the shared budget. UNVERIFIABLE does not fail the stage. Focused `/build` ends at the gated writer result.
7. One correction budget covers gate, claim, and later review corrections when those stages are in scope.

Builder is fusion-backed but not dual-writer: two models editing one tree is a write conflict, not fusion. The fused plan plus independent gate governance combines both models safely.

### 9.4 Reviewer — `fused-review`

1. Both lanes independently inspect the actual tree and run non-destructive checks.
2. Each returns the strict review JSON contract: `verdict`, findings, non-empty string `evidence[]`, `requiredFixes[]`, and non-empty `residualRisk`. Missing or malformed evidence or residual risk fails closed before envelope construction.
3. Parent code computes an authoritative envelope by unioning findings and selecting maximum severity.
4. A fresh reducer deduplicates and explains without deleting provenance.
5. Reducer prose cannot change the envelope's pass/fail result; the reducer may add findings or raise severity, never remove or downgrade.

A FAIL, BLOCKER/HIGH, unresolved required fix, empty evidence, or empty residual-risk assessment from either lane makes the envelope FAIL (or prevents a passing envelope) unless machine-verifiable evidence proves a finding factually invalid; that resolution remains in provenance. `reviewPassed` accepts only PASS/PASS WITH NOTES with non-empty evidence, non-empty residual risk, and no unresolved required fixes.

### 9.5 Security reviewer — `fused-review`

Same mechanics with a security contract covering project trust, config escalation, shell execution, process trees, secrets, provider data exposure, dependencies, artifact permissions, path validation, and supply chain. Cross-family security review is structural because both active profile models execute the role.

### 9.6 Documenter — `fused-documentation`

1. Both lanes independently assess the verified state read-only.
2. A fresh reducer produces one documentation plan constrained to observed behavior.
3. One BUILDER-lane process applies documentation changes under the documenter ceiling.
4. The immutable gate and repository checks run again.
5. Production behavior changes or regressions fail the workflow.

## 10. Command semantics

### 10.1 Standalone fusion-harness compatibility

- `/opinion` invokes `runPair`, rendering both independent answers with no reducer. One-lane failure may still display the surviving artifact, but status is partial/failed — never success.
- `/fusion` invokes `fusePair` with a neutral dual-lane worker brief (not a specialist role contract) and returns the anonymized, attributed reduction.
- `/auto-validate` invokes gated write plus claim verification on the shared primitives.
- `/system-prompt`, `/thinking`, `/fh-reset` retain their documented interfaces.
- Existing two-column UI, usage display, Escape behavior, session reset, and `/tmp/fusion-harness-*` compatibility remain regression contracts.
- Profile and lane overrides affect these commands and every other kor command equally.

### 10.2 Focused role commands

`/scout`, `/plan`, `/build`, `/review`, `/security`, `/document` are extension handlers, not exported prompt templates. Each invokes its role topology. Focused commands never expose a public one-lane option; internal test diagnostics may invoke one lane but are unreachable from host tool parameters or slash-command arguments.

### 10.3 Typed `subagent` tool

A named kor role means a logical topology, not one model: single mode returns one fused logical result; parallel mode runs fusion cells under the physical limit; chain mode passes the prior fused artifact, not a lane-only answer; builder/documenter writer overlap is rejected; project resources retain explicit trust; no parameter selects lane, model, topology, or solo mode.

### 10.4 `/parallel`

- Accepts unique read-only logical roles; default roles: scout, planner, reviewer, security-reviewer.
- Each role executes two workers plus its reducer; writer topologies are rejected.
- Output groups ARCHITECT, BUILDER, FUSED, and provenance under each role.
- Any cell failure fails the workflow; successful sibling artifacts remain available.

### 10.5 `/debate`

For every participant and round: both lanes independently create the role lens's position; a fresh reducer creates the attributed participant position; later rounds receive each participant's latest fused position plus a code-truncated running summary (not the full quadratic transcript history); the final judge is another fresh pair plus a fresh reducer preserving steel-manned dissent and uncertainty. Any participant worker, participant reducer, judge worker, or judge reducer failure fails the debate. This prevents "planner equals Claude" and "security equals OpenAI" — both models contribute to every position.

### 10.6 `/coordinate`

Kernel composition, in order:

1. fused scout (skipped when `--from-plan` supplies an approved plan)
2. fused planner (or load `--from-plan`); write workspace plan to `.kor/plan-<runid>.md` (configurable via `planOutputDir`)
3. optional stop after plan when `--plan-only`
4. ARCHITECT-designed immutable RED gate
5. single BUILDER writer implementation with persistent writer session within the run
6. unchanged gate execution; seeded corrections with learnings on failure
7. cross-family `verifyClaims` between gate-green and reviews; REFUTED joins the correction loop
8. parent-computed changeset (`git status`/`diff`) handed to reviewers with plan acceptance criteria and gate summary
9. fused correctness review and fused security review, concurrently within the physical bound (complementary adversarial vs fidelity briefs)
10. deterministic union of required fixes from either review
11. same BUILDER writer session correction (seeded) and unchanged gate rerun
12. repeat both reviews after every correction
13. stop at the shared correction cap
14. fused documentation assessment and one documenter writer only after gate and both reviews pass
15. final unchanged gate and repository validation
16. structured summary + durable `report.md`

Success requires: final gate exit 0; correctness and security envelopes each PASS/PASS WITH NOTES with non-empty evidence and non-empty residual-risk assessment; no unresolved required fix; documentation success when in scope; final repository validation success. `coordinateCompletionSatisfied` fails closed if either review lacks evidence-bearing pass criteria.

### 10.7 `/team`

Deterministic help/composition. It may dispatch a supported extension-owned workflow but cannot ask the host model to improvise orchestration.

## 11. Artifacts and provenance

Team/focused runs use private `/tmp/kor-pi-<run-id>/` directories:

```text
request.md
config.json
routes.json
manifest.json
calls.jsonl
events.jsonl
report.md
scout/        architect.md builder.md fused.md provenance.json agreement.json
planner/      architect.md builder.md fused.md provenance.json
builder/      validator.md gate.py gate-baseline.txt learnings.md claims.json claim-verdicts.json
              changeset.diff changeset-stat.txt round-1.md gate-round-1.txt
reviewer/     architect.json builder.json envelope.json fused.json provenance.json
security-reviewer/  architect.json builder.json envelope.json fused.json provenance.json
documenter/   architect.md builder.md fused-plan.md writer.md provenance.json
gate-final.txt
repository-validation.txt
summary.json
```

Workspace plan checkpoints (outside the private run dir) land at `.kor/plan-<runid>.md` by default (`planOutputDir`).

`routes.json` records: selected profile (`sota` or `workhorse`) and its selection source; both complete model identities and provider families; lane and reducer thinking with source; role topologies and effective tool reductions; provider extension paths/identities without secrets; project/global trust sources; immutable run-start timestamp and config digest; per-stage reducer order/family mapping for anonymized adjudication. It must not present roles as six independent model selections.

Each `provenance.json` records: worker/reducer artifact paths and hashes; complete model identities; fresh-session markers; structured fusion summary (consensus/conflicts/aOnly/bOnly/discarded) with source re-attribution after anonymized reduction; retry occurrences; degraded/partial status, which must be false for success.

`summary.json` aggregates latency, tokens, cache usage, cost, calls, and failures by profile, model, lane, role, stage, and total; totals must equal the child ledger in `calls.jsonl`. Directories are mode 0700, normal files 0600, sealed gates 0400. UI truncation never truncates the stored source artifact.

## 12. Sessions, providers, and cancellation

- Team and focused commands use fresh run-scoped sessions; the BUILDER writer session persists only within one run's correction rounds; reducers and judges are always fresh.
- Standalone harness sessions remain persistent, keyed by canonical repository, role, lane, complete `provider/model` identity, and profile. A profile or model switch never replays another model's transcript.
- Provider-extension discovery lives only in the kernel. Clean-room children retain `--no-skills --no-extensions --no-context-files`; the kernel restores only the selected provider extension. `claude-bridge` and `claude-agent-sdk` both remain supported provider routes.
- On POSIX, Escape, session shutdown, timeout, budget exhaustion, explicit cancellation, and normal parent completion (lane/process finish after successful or failed child exit) terminate every active process group and descendant so residual background tool children cannot survive. Windows receives best-effort direct-child termination; use OS isolation when descendant containment is required there.

## 13. Trust and security

- Package and global user config are trusted layers; project config is ignored under user scope.
- Approved project config can select `sota`/`workhorse`, lower thinking, and reduce tools only. It cannot redefine models, provider families, profile names, topology, writer/reducer lanes, the fusion requirement, or call-accounting rules.
- All reducers and judges are read-only. Scout/planner have no shell. Review roles may retain shell for non-destructive tests; shell is explicitly not a sandbox.
- Builder/documenter are the only topologies that can produce a writer, and only the BUILDER lane receives write/edit.
- Review envelopes are computed before reducer prose and are authoritative.
- Model identities and paths are validated before spawn and never interpolated into a shell command.
- Artifact outputs are treated as sensitive and private. Profile changes and explicit model flags are recorded in artifacts and status UI.

## 14. Migration from kor-pi 2.0 / schema version 1

Version 1 is not silently accepted once the version-2 loader ships: it fails closed with a targeted error naming this spec and the removed keys. `/kor-config --migrate` performs previewed, explicit, atomic migration:

1. Load and strictly validate the old file as version 1.
2. Seed both package profiles from version-2 defaults.
3. Map old `roles.planner.model/thinking` → `profiles.sota.architect`.
4. Map old `roles.builder.model/thinking` → `profiles.sota.builder`.
5. Preserve valid per-role tool reductions under version-2 `roles`.
6. List scout/reviewer/security/documenter model fields as **discarded** — roles no longer own models.
7. Set `activeProfile` to `sota` unless the user chooses `workhorse` in the preview.
8. Validate pair family diversity and model syntax before writing.
9. Show the complete new file and require confirmation.
10. Save a mode-0600 timestamped backup and atomically replace the source.

Project migration still requires project trust/approval and cannot migrate role models into project-owned profiles; it reports those routes and directs desired model changes to global trusted config. Prompt templates colliding with focused handlers are removed from package exports (retained as internal prompt assets); RPC discovery must show one owner per command, no duplicate numeric suffixes. Rollback = restore the v1 backup; no session/data migration either direction.

## 15. Implementation sequence and gates

**Phase A — Freeze existing compatibility traces.** Capture mocked traces for standalone commands, deterministic workflows, sessions, artifacts, usage, failures, cancellation; add a static rule forbidding child spawning outside the future kernel. *Gate:* all existing behavior observable before refactoring; direct spawn locations enumerated.

**Phase B — Introduce version-2 profiles.** Strict schema, trusted family registry, profile resolver, selection precedence, migration, status commands; `sota` and Grok-based `workhorse` defaults; remove role-level models from config types, defaults, frontmatter. *Gate:* changing one selected-profile lane changes every mocked command trace; invalid/same-family pairs fail before spawn.

**Phase C — Extract one kernel and bootstrap.** Move every spawn path, provider restoration, session operation, fusion reducer, gate operation, budget, cancellation, artifact write, and usage aggregation into the kernel; export one package bootstrap; convert the standalone fusion harness to an adapter without UI drift. *Gate:* no production spawn outside the kernel; standalone compatibility traces pass.

**Phase D — Convert focused roles and typed tool.** Implement `fused-read`, `gated-write`, `fused-review`, `fused-documentation`; register six focused commands; make typed-tool single/parallel/chain execute logical topologies; remove focused prompt templates from exports. *Gate:* every judgment-role trace has two workers and one fresh reducer; only BUILDER-lane writer traces have write/edit.

**Phase E — Recompose team workflows.** Build `/parallel`, `/debate`, `/coordinate`, `/team` only from kernel primitives; delete duplicate team reducers, gate loops, direct child runners, review orchestration. *Gate:* team workflow code contains no direct spawn, provider resolution, reducer construction, gate sealing, or correction implementation.

**Phase F — Artifacts, docs, and release validation.** Lane/profile-aware artifacts and exact usage totals; update all docs; run mocked and live profile validation. *Gate:* all acceptance criteria in §16 pass, working tree clean, HEAD pushed.

## 16. Release acceptance criteria

### 16.1 Static configuration

- `config/defaults.json` is version 2 with `activeProfile: "sota"` and exactly the `sota` and `workhorse` profiles.
- SOTA resolves Claude Agent SDK Fable 5/Sol at xhigh; workhorse resolves Grok 4.5/Terra at high.
- Both shipped profiles pass doctor/model discovery.
- No `roles.*.model` field exists in config, types, role frontmatter, status output, or docs examples; no default Haiku route remains.
- No YAML routing, `teams.yaml`, `/route`, solo switch, fusion-off switch, or automatic fallback exists.

### 16.2 Shared-kernel architecture

- The package exports one bootstrap extension; all command families import one resolver/kernel.
- No production `spawn`/`pi` child creation exists outside the kernel; no team module creates a reducer, judge, gate loop, provider extension, or session directly.
- All commands freeze one run profile before their first child.

### 16.3 Profile behavior

- `/kor-profile`, `--kor-profile`, `KOR_PI_PROFILE`, global config, and approved project selection obey documented precedence; explicit `--architect`/`--builder` flags beat the profile everywhere.
- `--kor-profile workhorse` visibly changes the models used by `/fusion`, `/scout`, and `/coordinate` in `routes.json` and `/kor-routes` with zero code edits.
- Session profile switching affects future standalone, focused, team, and typed-tool runs; in-flight runs cannot be rerouted.
- Identical, unavailable, malformed, or unknown-family pairs fail before spawn; known same-family user-override pairs warn prominently; `/kor-doctor` hard-fails only on the active profile's providers.
- Profile/model switches produce distinct persistent session keys.
- `/thinking` affects every command family; thinking above a model's registry ceiling (e.g. xhigh on `xai/grok-4.5`) is rejected.

### 16.4 Role traces

For scout, planner, reviewer, security-reviewer, and documenter assessment: both active profile identities appear in independent worker calls; both complete artifacts exist; one fresh reducer exists; fused output and provenance name both sources; a worker (after one retry) or reducer failure prevents success.

For builder: gate design precedes mutation; baseline is RED; only BUILDER writes; gate hash unchanged through corrections/final validation; one BUILDER writer session persists across correction rounds with seeded prompts and parent-maintained learnings; after a green gate, `verifyClaims` runs before reviews and REFUTED claims force correction; ARCHITECT triage is read-only and attributable.

For documenter: two read-only assessments and a fresh fused plan exist; only one BUILDER-lane writer mutates; unchanged gate and repository validation rerun.

### 16.5 Command behavior

- Focused roles are extension handlers, not exported prompt templates.
- `/opinion` has two independent workers and no reducer; `/fusion` has neutral dual-lane workers and one anonymized fresh reducer; `/auto-validate` uses the shared gated-write + claim-verification primitives; `/kor-replay` is read-only over finished artifacts.
- `/parallel` executes one fusion cell per role within physical concurrency/call budgets; `/debate` fuses each position and uses pair-plus-reducer judging; `/coordinate` follows §10.6 exactly; `/team` never delegates orchestration to the host; typed-tool modes return logical fused results and expose no lane bypass.

### 16.6 Review and failure safety

- Either reviewer lane FAIL makes the authoritative envelope FAIL; BLOCKER/HIGH findings cannot be removed or downgraded by reducer text (test with a seeded BLOCKER); contradictions and dismissed findings retain attribution/evidence.
- One-lane success never becomes fused success; a mocked dead lane triggers exactly one retry then fail-closed for verdict-bearing stages; `/opinion` renders partial failure visibly without claiming success.
- Correction-cap exhaustion skips documentation and fails; budget exhaustion fails before an excess child starts; cancellation kills nested children/grandchildren; concurrent writers are impossible in tests and runtime guards.

### 16.7 Artifacts and accounting

- Run directories/files have required private modes; `routes.json` names the profile and exactly two effective lane models; every fused role has lane, reducer, provenance, and usage artifacts; `summary.json` totals exactly match `calls.jsonl`; truncated UI output preserves complete private artifacts; artifacts record partial failures without claiming PASS.

### 16.8 Migration and trust

- Version 1 fails closed with an actionable migration message; migration is previewed, explicit, backed up, atomic; planner/builder map to SOTA lanes; role tool reductions survive; discarded model routes are reported.
- Project config cannot redefine profile models/families or escalate capabilities; headless project resources require explicit user-set approval.

### 16.9 Required live validation

Record artifact paths and summaries for:

1. SOTA `/opinion` proving Fable/Sol independent workers.
2. SOTA `/fusion` proving a fresh attributed merge.
3. Workhorse `/fusion` proving Grok 4.5/Terra.
5. Focused `/scout` proving two workers plus reducer.
6. Focused `/review` proving a non-downgrading dual review.
7. Two-round `/debate` proving fused positions and a fused fresh judge.
8. `/parallel --agents scout,planner` proving two logical fusion cells under physical limits.
9. Toy `/coordinate` proving fused scout/planner, gate-first one-writer build, two dual reviews, fused documentation, final green validation.
10. Forced lane/reducer failure proving retry-once-then-fail-closed while preserving successful artifacts.
11. Escape cancellation proving no descendant survives.
12. Global installation and command discovery from an unrelated directory.

Both SOTA and workhorse pairs receive real live calls. No profile is documented as supported solely from static config.

Final release gate:

```text
bun run test
bun pm pack --dry-run
bun audit
/kor-doctor
all required live validations
clean Git working tree
HEAD pushed to origin
```

## 17. Documentation requirements

- README leads with the two-lane fusion architecture and the two profiles, not a six-role/model table, and states that raw host chat is not automatically fused — kor commands are.
- `docs/ARCHITECTURE.md`: one bootstrap, kernel/adapters, topologies.
- `docs/CONFIGURATION.md`: version 2, both profiles, Grok workhorse, precedence, migration.
- `docs/SECURITY.md`: family independence, one writer, immutable gate, review envelopes, project restrictions, shell-is-not-a-sandbox.
- `docs/TESTING.md`: every mocked trace and live profile run.
- `docs/PROVENANCE.md`: credits fusion-harness and lists preserved compatibility contracts.
- `CHANGELOG.md`: version 3 is a deliberate routing/config break.
- This document (`docs/fusionspec.md`) is the authoritative implementation contract; `FUSION_NATIVE_ROUTING_SPEC.md` is superseded.

## 18. Explicit non-goals

No third active compute lane; no third named profile; no role-owned models or per-role tier tables; no N>2 ensembles or majority voting; no concurrent writers or fused writer; no automatic model fallback; no successful single-lane degradation; no fusion-off or solo mode; no persistent cross-run team memory; no YAML routing, `teams.yaml`, or `/route`; no host-model-driven workflow protocols.

## 19. Final architecture statement

kor-pi 3.0 is a configurable two-model fusion harness with six specialist role contracts.

- **SOTA:** Fable 5 + GPT-5.6 Sol at xhigh.
- **Workhorse:** Grok 4.5 + GPT-5.6 Terra at high.
- **Judgment:** complementary independent workers plus an anonymized attributed reducer — AND, not OR.
- **Action:** one gated writer governed by fused planning and immutable validation.
- **Safety:** deterministic envelopes, explicit trust, bounded calls, complete provenance, fail-closed execution.

One switch (`/kor-profile`) moves the whole machine between state-of-the-art and workhorse economics without ever breaking a fusion invariant. Changing a profile changes the compute pair everywhere; it never changes what the team is, how it fuses, or what safety guarantees apply.
