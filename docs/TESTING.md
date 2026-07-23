# Test and validation evidence

## Automated suite

Run `npm test` from the repository root. The 2026-07-23 verification passed:

1. TypeScript strict typecheck
2. Static package, six-role, least-privilege, routing, trust, deterministic-workflow, fusion, skill, and namespace contracts
3. Twenty-six Node behavioral tests
4. Pi RPC startup and discovery of **21 commands/resources**

Behavioral tests cover strict/invalid config, capability escalation rejection, trusted project precedence/confirmation, collision-resistant private fusion session identities, timeout, Escape/session cancellation, process-tree/grandchild termination, concurrency bounds, read-only parallel enforcement, writer overlap, complete debate artifact ordering/fresh judge, coordinate happy path, gate correction, reviewer/security failure, correction-cap exhaustion, documenter skip, strict verdict semantics, and sealed-gate execution/tamper detection.

Additional package check:

```text
npm pack --dry-run → PASS, kor-pi@2.0.0
```

## Global installation diagnostics

Global registration was replaced with the absolute existing path:

```text
/Users/leebarry/Projects/kor-pi
```

A headless RPC invocation of `/kor-doctor` passed:

- All six agents
- Scout/planner no-shell checks
- Read-only reviewer capability ceilings
- Strict schema/escalation validation
- Project-config ignored under user scope
- All six configured model lookups
- Claude SDK provider extension

`/kor-routes` reported parallelism `4`, timeout `3600s`, and the expected trusted defaults.

## Deterministic artifact fixture

`npm run integration:evidence` created `/tmp/kor-pi-integrated-mrxc5tnj` with ten contract artifacts, including `request.md`, `routes.json`, `scout.md`, `plan-fused.md`, `gate.py`, both review JSON files, documentation, and `summary.json`.

This fixture validates naming and state-order contracts without provider calls. It is not represented as a live model run.

## Live routed child

The shared runtime invoked `scout` with only `read` on `claude-agent-sdk/claude-haiku-4-5`. The child read `package.json`, returned package `kor-pi`, version `2.0.0`, and three extension entries, with exit `0`, stop reason `stop`, and empty stderr.

## Live mixed-provider parallel run

`/parallel --agents scout,security-reviewer ...` completed against the package repository:

```text
Artifacts: /tmp/kor-pi-h58Yoc
scout:            claude-agent-sdk/claude-haiku-4-5, exit 0
security-reviewer: openai-codex/gpt-5.6-sol, exit 0
summary.json:     ok=true
```

This proved extension-owned command execution, bounded fan-out, mixed-provider routing, per-role artifacts, and aggregate summary generation. Both agents noted dependency-range drift as a low supply-chain risk; the package subsequently pinned the four Pi runtime dependencies exactly to `0.81.1`.

## Live debate run

A two-participant, two-round debate completed with planner and security reviewer, followed by the fresh planner-route judge:

```text
Artifacts: /tmp/kor-pi-sOaaX8
Participants: planner, security-reviewer
Rounds: 2
Judge verdict: valid structured JSON
summary.json: ok=true
```

A prior debate topic about model-session strategy was refused by the Claude provider's usage-policy classifier and correctly produced `ok=false` in `/tmp/kor-pi-mxRURL`. Rephrasing to a benign package-documentation decision completed successfully. This demonstrates fail-closed participant handling and records provider-policy sensitivity as a residual operational risk.

## Live toy-repository coordinate run

A disposable Git repository at `/tmp/kor-pi-toy-coordinate` started with a dependency-free Node CLI supporting only help. The request was to add `--version`, print exactly `1.0.0`, test it, and document it.

`/coordinate` completed end to end:

```text
Artifacts: /tmp/kor-pi-Wtbp4P
State order: scout → planning → gate-design → build → reviews → documenter → complete
Gate baseline: RED
Builder rounds: 1
Gate round/final: exit 0
Correctness verdict: PASS
Security verdict: PASS
Corrections: 0/2
Documentation: completed
summary.json: ok=true
```

The artifact directory contains all required route, scout, independent-plan, fused-plan, immutable-gate, build, review, security, documentation, and summary files. Independent post-run checks passed:

```text
npm test             → 2/2 tests pass
node cli.mjs --version → 1.0.0
```

Temporary directories are intentionally not committed because they include model output. The run identifiers and validated summary outcomes are recorded here for durable evidence.

## Independent release reviews and closure loop

A full reviewer/security pass at `/tmp/kor-pi-s9Zadx` identified cancellation, strict-review, gate-integrity, session-privacy/identity, debate-handoff, and behavioral-test gaps. Those findings drove the final hardening work and expanded the suite from 13 to 26 tests.

A final targeted security re-review at `/tmp/kor-pi-security-rereview-mrxe8hw9` returned `PASS WITH NOTES` with **no release blockers**. It independently verified:

- Standalone `/auto-validate` seals one authoritative gate before builder execution, runs digest-verified mode-0400 snapshots, and has no post-baseline repair path.
- Fusion session keys separately hash canonical repository paths and complete provider/model identities; directories are 0700 and manifests 0600.
- Process-tree cancellation, strict fail-closed reviews, non-bypassable project confirmation, coordinate gate sequencing, complete debate handoffs, and mocked workflow coverage remain intact.
- `npm test`, package dry-run, production audit, and secret-pattern scan passed.
