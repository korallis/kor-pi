# Test and live-validation evidence

Verified on 2026-07-23 from `/Users/leebarry/Projects/kor-pi`.

## Automated release suite

```text
npm test
```

The suite performs strict TypeScript checking, static architecture/config validation, **28 behavioral tests across 11 test files**, and Pi RPC discovery of **22 commands/resources from one bootstrap**.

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

## Real provider-backed profile matrix

The following are real kernel calls, not static fixtures. Every successful fusion directory contains `routes.json`, `calls.jsonl`, complete independent lane artifacts, `fused.md` or `fused.json`, `provenance.json`, and `summary.json`.

1. **SOTA `/opinion`** — Fable 5 and Sol independent workers, no reducer:
   - `/tmp/kor-pi-mrxguuct-209dec48-GZFE3B`
2. **SOTA `/fusion`** — Fable 5 and Sol plus fresh attributed reducer:
   - `/tmp/kor-pi-mrxgsez0-ada7e4e0-PM4imi`
3. **Workhorse `/fusion`** — Sonnet 5 and Terra at high:
   - `/tmp/kor-pi-mrxgt7aj-1ed25734-ir47Si`
4. **Grok workhorse override `/fusion`** — `xai/grok-4.5` and Terra; profile remains `workhorse`:
   - `/tmp/kor-pi-mrxgtswe-214fab0a-jFh0Ul`
5. **Focused fused `/scout`** — two read-only workers and fresh reducer:
   - `/tmp/kor-pi-mrxgv5tl-f6a0c2ce-ZusOFc`
6. **Focused fused `/review`** — two strict contracts, authoritative non-downgrading envelope, reducer:
   - `/tmp/kor-pi-mrxgwyzc-f849c90f-WyMHGm`

All six runs completed with `summary.json.ok=true`. The three shipped/override model pairs were therefore validated by live calls rather than config inspection alone.

Reproduction:

```bash
node scripts/create-live-validation-evidence.mjs quick
node scripts/create-live-validation-evidence.mjs roles
```

## Real deterministic workflow matrix

### Parallel

`scout,planner` executed as two logical SOTA fusion cells under one physical semaphore:

- `/tmp/kor-pi-mrxgzb6f-c73ba317-RsnSW3`

Both cells contain ARCHITECT, BUILDER, fresh fused reduction, and provenance. Summary is green.

### Two-round debate

Planner and security-reviewer each ran as fused positions for two complete rounds on workhorse, followed by a fresh pair-plus-reducer judge preserving dissent:

- `/tmp/kor-pi-mrxh13u7-736b054a-CmhCax`

Summary records two rounds, both participants, and `freshJudge=true`.

### Toy coordinate

A disposable Git repository requested `--version`, an exact `1.0.0` test, and README documentation. The final successful run is:

- `/tmp/kor-pi-mrxhk9qj-9e743f1a-M9WI5H`

Observed order: fused scout → fused planner → ARCHITECT-designed valid Python gate → baseline RED → one Terra writer → unchanged gate green → dual correctness and security reviews → fused documentation assessment → one documentation writer → unchanged final gate → repository test. `summary.json.ok=true`; correctness/security passed; `npm test` passed in the toy repository.

Two earlier red attempts are retained as useful fail-closed evidence:

- `/tmp/kor-pi-mrxh6zbh-486caf55-70MYT9` — validator returned prose instead of Python; gate failed and workflow did not claim success.
- `/tmp/kor-pi-mrxhdrc9-4eed948a-dGvdnd` — valid gate incorrectly used `__file__` outside the target tree; immutable failures exhausted the cap and documentation was skipped.

Those failures produced a hardening change: validator output is syntax-checked before sealing, gets exactly one correction retry, and gates resolving targets through `__file__` are rejected in favor of `Path.cwd()`. The final run proves the corrected path.

Reproduction:

```bash
node scripts/run-live-workflows.mjs parallel
node scripts/run-live-workflows.mjs debate
node scripts/run-live-workflows.mjs coordinate
```

## Forced retry/failure and cancellation

Deterministic integration evidence preserves a successful SOTA fixture, workhorse fixture, and a dead BUILDER lane that retries exactly once then remains failed/partial:

- `/tmp/kor-pi-integrated-sota-mrxhsyzl`
- `/tmp/kor-pi-integrated-workhorse-mrxhsyzn`
- `/tmp/kor-pi-integrated-failure-retry-mrxhsyzn`

`npm test` also launches real local descendants: timeout and AbortSignal cancellation return 124/130, and a grandchild scheduled to write a survival marker never survives process-group termination. Budget and semaphore tests prove no excess call/writer starts. Sealed-gate tests prove unchanged execution and tamper rejection.

## Global install and discovery

The package registration is the absolute checkout `/Users/leebarry/Projects/kor-pi`. RPC smoke starts Pi with `--no-extensions`, explicitly loads only `extensions/kor-pi.ts`, and discovers all 21 extension commands plus `skill:kor-team` (22 resources total). `/kor-doctor` checks active-profile models as errors and inactive profiles as warnings. Discovery works from unrelated directories because registration is absolute.

## Evidence handling

`/tmp` artifacts contain provider output and may include repository excerpts; they are mode 0700/0600 and are not committed. The paths and outcomes above are the durable audit index. Integration fixtures are clearly marked `fixture:true`; provider-backed runs are marked `live:true`.
