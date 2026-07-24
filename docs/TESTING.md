# Test and live-validation evidence

Verified on 2026-07-23 from `/Users/leebarry/Projects/kor-pi`.

## Automated release suite

```text
bun run test
```

Use `bun run test`, not `bun test`: the latter invokes Bun's test runner directly and skips typecheck, static validation, and RPC smoke. The full suite performs strict TypeScript checking, static architecture/config validation, **62 behavioral tests across 19 test files**, and Pi RPC discovery of **23 commands/resources from one bootstrap**. The behavioral runner fails if packaging omits every test; published tarballs include the suite so installation cannot report a false zero-test pass.

Behavioral coverage includes:

- Mission Deck event contract, JSONL streaming mapping, secret redaction, subscriber fault isolation, and listener leak disposal
- responsive snapshot/property rendering at 50/80/100/120/140/220 columns, ANSI width clamps, monochrome semantics, focus, 250 ms throttle, timer cleanup, and headless degradation
- Mission Deck 2.0 model-first cards, fusion receipts, activity trails, and focus-overlay contract
- complementary lane briefs, anonymized order-swapped reduction, agreement-aware reducer thinking, and fusion-header fail-closed parse
- claim verification (CONFIRMED/REFUTED/UNVERIFIABLE), plan-file checkpoints, seeded correction/learnings contracts, and durable mission `report.md`
- version-2 schema, profile selection precedence, SOTA/workhorse pairs, Grok thinking ceiling, and cross-family validation
- version-1 migration, project trust, role tool ceilings, and escalation rejection
- authoritative review envelope union, seeded BLOCKER non-downgrade, and `PASS WITH NOTES`
- retry/budget/writer architecture contracts and correction-cap/documenter-skip behavior
- physical concurrency, timeout, cancellation, descendant/grandchild termination
- immutable gate seal and tamper failure
- artifact modes, frozen routes, calls-ledger/summary accounting, provenance, and symlink escape rejection
- bounded stdout/stderr and JSONL input, residual descendant cleanup after normal completion, and evidence-required review contracts
- focused/team command ownership, parallel writer rejection, debate rounds/fresh judge, and typed-tool lane-bypass rejection

The test output is intentionally printed to stdout. Additional release commands:

```text
bun pm pack --dry-run
bun audit
```

The 2026-07-23 security sweep also verified a fresh-copy `bun install --frozen-lockfile`, full `bun run test`, Bun-native test compatibility, package dry-run, native advisory audit, registry signatures/attestations, ShellCheck, and high-confidence secret history scan. See [`validation/security-sweep-3.0.1.md`](../validation/security-sweep-3.0.1.md).

## Fusion intelligence + Mission Deck 2.0 evidence

Provider-free mechanical gates and production-renderer Mission Deck screenshots for the intelligence redesign are indexed under [`validation/run-1/EVIDENCE.md`](../validation/run-1/EVIDENCE.md). Live provider matrix re-runs remain blocked without credentials and are not claimed there.

## Mission Deck end-to-end evidence

The provider-free suite uses recorded/fake Pi JSONL streams containing `message_update`, `tool_execution_start`, `tool_execution_update`, `tool_execution_end`, and `message_end`. It proves that streamed deltas provide proof-of-life while usage remains counted once from completion. Snapshot tests cover full/compact/off, rail, live lanes, sealed RED/GREEN gate state, envelope severity chips, cancellation glyphs, resize tiers, monochrome output, and Mission Deck 2.0 cards/receipts/overlay contracts.

Real `/tmp/kor-pi-*` runs listed below remain valid execution evidence. New runs record `{ "ui": { "mode": "full", "deck": "kor-mission-deck" } }` in `routes.json`; Mission Deck itself writes nothing and persists no streamed thinking. Global RPC smoke verifies that default Deck registration does not corrupt JSON/RPC and that `/kor-ui` is discoverable from the single bootstrap.

Verified end to end at `2026-07-23T15:31:53Z` (Mission Deck QA under the then-current npm release gate; see [`validation/mission-deck-qa.md`](../validation/mission-deck-qa.md)):

- Full package suite: typecheck, static validation, behavioral tests, and 23-resource RPC smoke PASS.
- Package dry-run: PASS; all five `extensions/tui/*.ts` modules included.
- Production audit: 0 high-or-above vulnerabilities.
- Global install: PASS; settings records `/Users/leebarry/Projects/kor-pi`.
- Unrelated-CWD global RPC: `/kor-ui compact` and `/kor-doctor` PASS with no extension errors.
- Real pseudo-terminal startup: `/tmp/kor-mission-deck-tui.log` contains the default `KOR · sota · ready` footer and exits cleanly with no stderr.
- Deterministic artifact evidence: `/tmp/kor-pi-integrated-sota-mrxo4rzr`, `/tmp/kor-pi-integrated-workhorse-mrxo4rzt`, and `/tmp/kor-pi-integrated-failure-retry-mrxo4rzu`.

Current reproduction uses the Bun release gate:

```bash
bun run test
bun run integration:evidence
bun pm pack --dry-run
```

## Provider routing verification — 3.0.1

The active Pi registry was queried with `pi --list-models claude` and `pi --list-models grok`. It exposed `claude-agent-sdk/claude-fable-5` and `xai/grok-4.5`; the shipped profiles were corrected to those provider identities. Direct clean-session calls returned `FABLE_SDK_OK` and `GROK_WORKHORSE_OK` at their configured thinking levels. The kernel-backed live matrix then completed both profiles with `summary.json.ok=true`:

- SOTA SDK Fable/Sol: `/tmp/kor-pi-mrxjel40-61b8752b-LS99bY`
- Workhorse Grok/Terra: `/tmp/kor-pi-mrxjf7yb-5270d9ea-FzE6Y7`

## Real provider-backed profile matrix

The following are real kernel calls, not static fixtures. Every successful fusion directory contains `routes.json`, `calls.jsonl`, complete independent lane artifacts, `fused.md` or `fused.json`, `provenance.json`, and `summary.json`.

1. **SOTA `/fusion`** — `claude-agent-sdk/claude-fable-5` and Sol plus fresh attributed reducer:
   - `/tmp/kor-pi-mrxjel40-61b8752b-LS99bY`
2. **Workhorse `/fusion`** — `xai/grok-4.5` and Terra at high:
   - `/tmp/kor-pi-mrxjf7yb-5270d9ea-FzE6Y7`

Both 3.0.1 runs completed with `summary.json.ok=true`. Both shipped model pairs were validated by live calls rather than config inspection alone.

Reproduction:

```bash
node scripts/create-live-validation-evidence.mjs quick
node scripts/create-live-validation-evidence.mjs roles
```

## Deterministic workflow verification

The provider-routing correction does not change workflow composition: every focused and team command resolves the same frozen profile through the shared kernel. The automated suite verifies parallel overlap protection, debate rounds and fresh judging, coordinate gate/review/documentation ordering, corrections, cancellation, and provenance. Provider-backed workflow validation can be reproduced when needed with:

```bash
node scripts/run-live-workflows.mjs parallel
node scripts/run-live-workflows.mjs debate
node scripts/run-live-workflows.mjs coordinate
```

No pre-3.0.1 provider artifact is claimed as 3.0.1 release evidence.

## Forced retry/failure and cancellation

Deterministic integration evidence preserves a successful SOTA fixture, workhorse fixture, and a dead BUILDER lane that retries exactly once then remains failed/partial:

- `/tmp/kor-pi-integrated-sota-mrxjoubl`
- `/tmp/kor-pi-integrated-workhorse-mrxjoubn`
- `/tmp/kor-pi-integrated-failure-retry-mrxjoubn`

`bun run test` also launches real local descendants: timeout and AbortSignal cancellation return 124/130, and a grandchild scheduled to write a survival marker never survives process-group termination. Budget and semaphore tests prove no excess call/writer starts. Sealed-gate tests prove unchanged execution and tamper rejection.

## Global install and discovery

The package registration is the absolute checkout `/Users/leebarry/Projects/kor-pi`. RPC smoke starts Pi with `--no-extensions`, explicitly loads only `extensions/kor-pi.ts` plus the package skill path, and discovers **23 commands/resources** from one bootstrap (including `/kor-ui` and `skill:kor-team`). `/kor-doctor` checks active-profile models as errors and inactive profiles as warnings. Discovery works from unrelated directories because registration is absolute.

## Evidence handling

`/tmp` artifacts contain provider output and may include repository excerpts; they are mode 0700/0600 and are not committed. The paths and outcomes above are the durable audit index. Integration fixtures are clearly marked `fixture:true`; provider-backed runs are marked `live:true`.
