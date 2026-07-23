# Test and live-validation evidence

Verified on 2026-07-23 from `/Users/leebarry/Projects/kor-pi`.

## Automated release suite

```text
npm test
```

The suite performs strict TypeScript checking, static architecture/config validation, **29 behavioral tests across 11 test files**, and Pi RPC discovery of **22 commands/resources from one bootstrap**.

Behavioral coverage includes:

- version-2 schema, profile selection precedence, SOTA/workhorse pairs, Grok thinking ceiling, and cross-family validation
- version-1 migration, project trust, role tool ceilings, and escalation rejection
- authoritative review envelope union, seeded BLOCKER non-downgrade, and `PASS WITH NOTES`
- retry/budget/writer architecture contracts and correction-cap/documenter-skip behavior
- physical concurrency, timeout, cancellation, descendant/grandchild termination
- immutable gate seal and tamper failure
- artifact modes, frozen routes, calls-ledger/summary accounting, and provenance
- focused/team command ownership, parallel writer rejection, debate rounds/fresh judge, and typed-tool lane-bypass rejection

The test output is intentionally printed to stdout. Additional release commands:

```text
npm pack --dry-run
npm audit --omit=dev --audit-level=high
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

`npm test` also launches real local descendants: timeout and AbortSignal cancellation return 124/130, and a grandchild scheduled to write a survival marker never survives process-group termination. Budget and semaphore tests prove no excess call/writer starts. Sealed-gate tests prove unchanged execution and tamper rejection.

## Global install and discovery

The package registration is the absolute checkout `/Users/leebarry/Projects/kor-pi`. RPC smoke starts Pi with `--no-extensions`, explicitly loads only `extensions/kor-pi.ts`, and discovers all 21 extension commands plus `skill:kor-team` (22 resources total). `/kor-doctor` checks active-profile models as errors and inactive profiles as warnings. Discovery works from unrelated directories because registration is absolute.

## Evidence handling

`/tmp` artifacts contain provider output and may include repository excerpts; they are mode 0700/0600 and are not committed. The paths and outcomes above are the durable audit index. Integration fixtures are clearly marked `fixture:true`; provider-backed runs are marked `live:true`.
