# kor-pi 3.0.1 security and dependency sweep

Verified: 2026-07-23  
Branch: `security/full-sweep-bun`  
Scope: kernel process/filesystem boundaries, coordinate completion, review contracts, project trust, dependency graph, package installation, release packaging, scripts, secrets, and documentation

## Verdict

**PASS after remediation.** All reproducible vulnerabilities found by this sweep have regression tests and are fixed on this branch. Native Bun and npm advisory data reported zero known dependency vulnerabilities at scan time.

kor-pi is still not an operating-system sandbox. Provider children, review shell commands, repository tests, and generated Python acceptance gates run with the host user's authority. Use a disposable VM/container for genuinely untrusted repositories.

## Findings and remediation

### HIGH — artifact symlink overwrite

Before remediation, `writeArtifact()` followed a pre-existing final-component symlink. An isolated exploit redirected `artifacts/result.md` to an external victim file and changed the victim from `SAFE` to `OVERWRITTEN`.

Fixed by:

- validating lexical and real artifact-root containment;
- rejecting symlink roots, parents, and targets;
- writing through an exclusive `O_NOFOLLOW` temporary regular file, syncing, then atomically renaming;
- opening calls-ledger append with `O_NOFOLLOW`; and
- no longer disclosing the sealed-gate path in the writer prompt.

Regression: `artifact writes reject symlink targets without modifying external files` covers target and parent symlink attacks.

### HIGH — evidence-free authoritative review PASS

Before remediation, both lanes could return `PASS` with `evidence: []` and an empty residual-risk string. Parent code then produced an authoritative PASS and `reviewPassed()` returned true.

Fixed by strict parsing of non-empty string evidence, residual-risk assessment, finding fields, and required fixes. Unknown finding fields and coerced object values are rejected. `reviewPassed()` independently requires evidence and residual risk.

Regressions cover absent evidence, absent residual risk, object coercion, empty finding evidence, unknown fields, high-severity non-downgrade, and unresolved required fixes.

### HIGH — unbounded child output / memory exhaustion

Before remediation, an isolated child emitted 12 MiB and the parent retained all 12 MiB. Model-authored gates, test commands, and provider stderr could exhaust parent memory before timeout.

Fixed by an 8 MiB bound per captured stdout/stderr stream, explicit truncation markers, a 1 MiB JSONL-event bound, and continued stream draining. Oversized JSONL events are discarded rather than parsed.

Regression: `child output is bounded while streams continue to drain`.

### MEDIUM — residual descendants after successful parent exit

Cancellation killed descendants, but successful parent completion did not explicitly clean up an unref'd background descendant in the same process group.

Fixed by terminating the process group on normal completion as well as timeout/cancellation. Regression: `a successful parent cannot leave a background descendant running` (POSIX).

### MEDIUM — packaged validation silently ran zero behavioral tests

The first packed-tarball verification exposed that `tests/` was excluded from the published file list. `bun run test` therefore reported `0` behavioral tests yet exited successfully.

Fixed by shipping the compact behavioral suite, adding a runner that fails when no `*.test.mjs` files are present, and statically requiring both `tests` and `bun.lock` in the package manifest. A packed-tarball frozen install now executes all 45 tests.

### MEDIUM — coordinate completion test did not execute its claim

The reported file begins with `import assert from "node:assert/strict";`. That import is the standard Node strict-assertion built-in, adds no dependency, and passes under both Node and Bun. It is not a vulnerability.

The real issue was that `coordinate completion accepts PASS WITH NOTES and skips documenter on failure` only regex-matched source text. It did not execute completion behavior.

Fixed by adding and using a typed `coordinateCompletionSatisfied()` predicate. The replacement executable matrix verifies:

- a green gate plus evidence-bearing `PASS WITH NOTES` envelopes and successful documentation passes;
- a red gate fails;
- either FAIL verdict fails;
- unresolved required fixes fail;
- missing evidence fails; and
- documentation failure fails.

Coordinate also explicitly rejects a non-green gate before reviews/documentation.

## Bun migration

Bun is now the repository's frozen package manager:

- `packageManager: bun@1.3.14` and Bun engine requirement;
- committed `bun.lock`; removed `package-lock.json`;
- exact direct and development dependency versions;
- installer uses `bun install --frozen-lockfile` and `bun run test`;
- release docs use `bun pm pack --dry-run` and `bun audit`.

Important: use **`bun run test`**, not `bun test`. `bun test` invokes Bun's test runner directly and skips package-script typecheck, static validation, and RPC smoke stages. Both commands were run during this sweep, but only `bun run test` is the release gate.

## Dependency results

| Check | Result |
|---|---|
| `bun audit --json` | `{}` — zero known advisories |
| npm audit before lock migration | zero known vulnerabilities across 137 dependencies |
| `npm audit signatures` before lock migration | 129 verified registry signatures; 29 verified attestations |
| Fresh-copy `bun install --frozen-lockfile` | PASS; 128 packages installed from committed lock |
| `bun outdated` | No in-range updates; only major-line Typebox/TypeScript/Node-types releases |
| `bun pm untrusted` | `@google/genai` no-op preinstall and `protobufjs` compatibility-warning postinstall remain blocked |
| `bun pm pack --dry-run` | PASS; 85 files including `bun.lock` and the behavioral suite, approximately 0.39 MiB unpacked |

Typebox remains exactly `1.1.38` because every Pi 0.81.1 package pins that version. Updating kor-pi alone to Typebox 1.3.7 would create framework version skew without addressing a known advisory. TypeScript 7 and Node type definitions 26 are breaking/toolchain major updates and were not bundled into a security patch.

The GitHub Dependabot alerts API could not be queried with the current token (`FORBIDDEN: insufficient permissions`). This is an observability limitation, not a hidden passing result. It is offset here by independent Bun and npm advisory checks; enabling Dependabot remains recommended.

## Full verification

- `bun install --frozen-lockfile` — PASS.
- `bun run test` — PASS: strict TypeScript, static security/architecture validation, **45/45 behavioral tests**, RPC smoke with 23 resources.
- `bun test` — PASS: 45/45 tests under Bun's runner (compatibility check only).
- Fresh-copy frozen install + full test + audit + package dry-run — PASS.
- `bun pm pack --dry-run` — PASS; packed-tarball frozen install executes all 45 behavioral tests.
- `bun audit --json` — PASS, zero advisories.
- `shellcheck scripts/*.sh` — PASS.
- High-confidence secret scan across all Git history — PASS; no key/token/private-key patterns found.
- `git diff --check` — PASS.
- Mission Deck screenshots regenerated through production renderer — PASS.

## Residual risks

1. Bash/tool execution and generated gates are not sandboxed and inherit host authority.
2. Provider processes require access to provider credentials; least-privilege credentials and OS isolation remain operator responsibilities.
3. A same-user malicious process can race filesystem operations beyond guarantees available from portable Node path APIs; no-follow, exclusive creation, containment checks, private modes, and reduced path disclosure materially narrow this risk but do not replace a sandbox.
4. Bun's pluggable `bun pm scan` has no scanner configured. No new third-party scanner package was introduced solely for this sweep; native `bun audit` and npm audit were used instead.
5. Windows lacks POSIX process-group signaling; direct-child termination is best effort and OS isolation is required for strong descendant containment.
6. Dependabot API visibility requires additional GitHub token permission.
