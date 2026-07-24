# Security model

## Trust and provider independence

Pi extensions run with the host account's permissions. Review source before installation. Package/global config is trusted user input. Project config/agents are repository-controlled, ignored by default, and require Pi project trust plus explicit approval. Headless approval must be user-set through `KOR_PI_APPROVE_PROJECT_RESOURCES=1`; a model/tool argument cannot grant it.

Profiles use two provider families to reduce correlated blind spots. Identical lane identities are always invalid. Shipped/project same-family pairs fail. Explicit trusted user same-family overrides emit prominent doctor and run warnings. Providers receive delegated prompts and any repository data a role reads.

## One writer

Only BUILDER-lane `gated-write` and `fused-documentation` stages can receive `write`/`edit`. The kernel holds a one-writer guard and rejects overlap. ARCHITECT, reducers, judges, scout, and planner are read-only. Parallel/debate reject writer topologies. Documenter assessment is fused read-only; only its final BUILDER-lane writer mutates.

Reviewer/security-reviewer retain `bash` to run non-destructive checks. **Bash is not a sandbox.** Shell commands execute with the host account's authority. Tool ceilings reduce accidental capability but are not OS isolation; use a VM/container for untrusted code.

## Immutable acceptance gate

Before builder mutation, ARCHITECT designs an executable gate. Parent code writes it to the private run directory, hashes it, changes it to mode 0400, and requires baseline RED. Each execution verifies the digest and runs a fresh private snapshot. Every build/review correction and final documentation state uses unchanged authoritative bytes. Missing `uv`, timeout, cancellation, baseline-green, digest mismatch, or final failure closes the run.

After a green gate, parent code extracts writer CLAIM lines and an ARCHITECT-family read-only verifier returns CONFIRMED/REFUTED/UNVERIFIABLE; REFUTED claims re-enter the shared correction budget before reviews. Writer prose is never treated as proof of pass.

Generated validators are executable code. Their contract requires deterministic local non-destructive checks, but users should inspect artifacts and use OS isolation where required.

## Non-downgrading review envelopes

Correctness and security each run on both profile lanes. Each lane emits strict JSON with non-empty observed evidence and a residual-risk assessment; missing or malformed evidence fails before envelope construction. Parent code unions findings/evidence/required fixes before reducer prose. Either lane FAIL, any BLOCKER/HIGH, any unresolved required fix, or missing evidence makes the authoritative envelope FAIL. A reducer can deduplicate/explain or increase severity, never erase, dismiss, or downgrade. Contradictions retain lane attribution.

One-lane success is not fused success. A failed worker receives exactly one kernel retry; verdict-bearing stages then fail closed. `/opinion` may preserve surviving output as partial evidence, but cannot claim success.

## Processes, budgets, and cancellation

Children run clean-room with `--no-session --no-skills --no-extensions --no-context-files`; only the selected provider extension is restored. Model/path arguments are argv entries, never shell interpolation. Captured stdout/stderr is bounded to 8 MiB per stream, oversized JSONL events are discarded, and streams continue draining to avoid deadlock or parent-memory exhaustion. `maxParallel` counts physical children and `maxWorkflowCalls` reserves calls before launch. On POSIX, timeout, Escape, session shutdown, budget exhaustion, explicit cancellation, and normal parent completion terminate the process group so background descendants do not survive. Windows receives best-effort direct-child termination; use OS isolation when descendant containment is required there.

## Artifacts

Run directories are mode 0700, normal artifacts 0600, and sealed gates 0400. Artifact paths reject traversal and symlinked roots/parents/targets; regular writes use exclusive temporary files plus atomic rename, and ledger append opens with no-follow semantics. The writer is not told the private gate path. Artifacts may contain private source excerpts, paths, model output, usage, and provider identities. No secret values are intentionally written. `routes.json`, `calls.jsonl`, per-role provenance, and summary make every model/retry/failure attributable. Treat artifacts as sensitive and inspect before sharing.

## Configuration restrictions

Strict version-2 validation rejects unknown/malformed fields, role-owned models, missing lanes, invalid thinking (including Grok xhigh), unknown families, bad bounds, and capability escalation. Project config cannot redefine profiles, models, families, topology, writer/reducer lanes, call accounting, or fusion requirements. Version 1 fails closed until explicit migration.

## Operational guidance

- Keep provider/Git credentials least-privileged and out of config.
- Decline project resources in unfamiliar repositories.
- Review `git diff` before commit/push/deploy.
- Use the committed `bun.lock`; install with `bun install --frozen-lockfile`, validate with `bun run test`, and scan with `bun audit`. Do not substitute `bun test`, which skips the full package gate.
- Run project-specific dependency, secret, policy, and supply-chain scanning.
- Treat model claims as untrusted until grounded in repository/test evidence.
- Use operating-system isolation for genuinely untrusted build or review commands.
