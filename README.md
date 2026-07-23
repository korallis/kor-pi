# kor-pi

`kor-pi` is a globally installable [Pi](https://github.com/earendil-works/pi) package for methodical, multi-model software delivery. It combines six isolated specialist agents, strict model/capability routing, deterministic team workflows, inspectable run artifacts, and the fusion-harness planning and immutable-gate engine.

## Team and default routing

| Agent | Default route | Responsibility | Capabilities |
|---|---|---|---|
| `scout` | Claude Haiku 4.5, low | Fast repository reconnaissance | `read`, `grep`, `find`, `ls` |
| `planner` | Claude Fable 5, high | Implementation-ready design and validation | `read`, `grep`, `find`, `ls` |
| `builder` | GPT-5.6 Sol, high | Implementation and validation | Read/write/edit/shell |
| `reviewer` | Claude Fable 5, high | Independent correctness review and test execution | Read-only files plus `bash` |
| `documenter` | Claude Haiku 4.5, medium | Canonical final-state documentation | Read/write/edit/shell |
| `security-reviewer` | GPT-5.6 Sol, high | Cross-family security and privacy review | Read-only files plus `bash` |

Each delegated task runs in a separate clean-room `pi` process. Children use `--no-session`, `--no-skills`, `--no-extensions`, and `--no-context-files`; only the required model-provider extension is restored. Team workflows remain stateless between runs. Explicit artifacts, rather than ambient conversation memory, carry evidence between stages.

Tool restrictions are capability ceilings, not suggestions. Routing overrides may reduce a role's tools but cannot add tools absent from its trusted agent definition. Scout and planner have no shell. Reviewers retain `bash` to run non-destructive tests; shell access is not a sandbox.

## Global installation

Requirements: Pi `>= 0.81.1`, Node `>= 22.19`, `uv`, configured authentication for selected models, and `claude-agent-sdk-pi` for the default Claude routes.

> **Before installing:** review the source and `docs/SECURITY.md`. The package runs extensions, dependency scripts, and role-approved shell/write tools with your host account's authority; selected Anthropic/OpenAI providers receive delegated prompts and files agents read; installation persists the package path in global Pi settings. Use OS isolation for untrusted repositories.

```bash
git clone git@github.com:korallis/kor-pi.git
cd kor-pi
npm run install:global
```

The installer uses `npm ci` when a lockfile is present, runs the complete validation suite, and registers the repository's resolved absolute path with Pi. Verify after restarting Pi or running `/reload`:

```text
/kor-doctor
/kor-routes
/kor
```

Because this is a local Pi package, edits become active after `/reload`; reinstall only after moving the checkout or changing package registration.

## Deterministic workflows

These are extension-owned command handlers, not host-model prompt protocols:

```text
/coordinate Implement the new audit export end-to-end
/parallel --agents scout,planner,reviewer Assess migration risks
/debate --agents planner,security-reviewer Choose a job architecture
```

### `/coordinate`

`/coordinate` executes a bounded state machine:

1. Scout reconnaissance.
2. Independent read-only plans on the planner and builder routes.
3. Fresh planner-route fusion into one plan and acceptance criteria.
4. Validator design of an immutable `uv` gate before builder modification; the baseline must be RED. The parent seals a SHA-256 digest and a read-only authoritative copy.
5. Builder implementation, followed by an integrity check and execution of a fresh private snapshot of the same gate.
6. Independent correctness and security reviews in parallel with validated JSON verdicts.
7. Structured findings returned to the builder, with the same gate rerun after every correction.
8. Stop at the configured correction cap.
9. Documenter execution only after the gate and both reviews pass.
10. One final gate run and a machine-readable summary.

Completion requires gate exit `0`, both reviews to return `PASS` or `PASS WITH NOTES`, and successful documentation. Any malformed review, failed child, exhausted correction cap, or failed final gate closes the workflow as failed.

### `/parallel`

The command fans one task out to explicitly selected agents, respects configured concurrency, rejects duplicate roles, and rejects any multi-agent fan-out containing a write-capable role because reads and writes would overlap in the shared working tree. Every participant receives a reduced read-only tool set (including removal of shell), results and a summary are persisted, and Escape cancels the whole process tree.

### `/debate`

The command runs bounded independent rounds, gives each rebuttal paths to every complete prior-round artifact, and then starts a fresh read-only judge on the planner route. The judge reads all round artifacts and must emit a structured evidence-weighted verdict with steel-manned dissent. Participant failure, judge failure, timeout, or cancellation closes the debate as failed.

### Focused delegation and compatibility protocol

`/scout`, `/plan`, `/build`, `/review`, `/security`, and `/document` remain focused prompt templates backed by the typed `subagent` tool. `/team` remains a compatibility prompt protocol for user-directed composition. The Markdown files for `coordinate`, `parallel`, and `debate` remain in the repository as internal protocol references but are not exported as competing prompt-template commands.

## Run artifacts

Every deterministic workflow creates a private `/tmp/kor-pi-<run-id>/` directory. Coordinate runs include:

```text
request.md             config.json              routes.json
scout.md               planner-a.md             planner-b.md
plan-fused.md          gate.py                  gate-baseline.txt
builder-round-N.md     gate-round-N.txt         review.json
security-review.json   documentation.md          summary.json
```

Review JSON contains a verdict, severity-ranked findings, exact evidence, required fixes, and residual risk. Team artifacts are run-scoped and do not create cross-run memory. Treat model-generated artifacts as potentially sensitive and inspect them before sharing.

## Fusion-harness commands

The standalone fusion engine remains available:

- `/fusion <task>` — two independent read-only answers followed by one fresh architect-route critical merge.
- `/opinion <task>` — two independent read-only answers without a merge.
- `/auto-validate <task>` — validator creates and SHA-256 seals an immutable gate first; builder and bounded corrections run verified private snapshots of it.
- `/system-prompt` — inspect effective role prompts.
- `/thinking` — inspect or retune architect/builder thinking levels.
- `/fh-reset` — reset persistent standalone fusion sessions for the current repository.

Fusion ARCHITECT resolves from the trusted `planner` route and BUILDER from the trusted `builder` route. Explicit `--architect` and `--builder` startup overrides take highest precedence. Supported tuning also includes validation limits, validator escalation, role system prompts, role thinking levels, and child timeout. Standalone fusion keeps model-and-repository-keyed sessions and `/tmp/fusion-harness-*` artifact layout. Canonical repository paths and the complete provider/model identity are independently hashed to avoid cross-project or cross-provider collisions; session roots are mode 0700 and manifests mode 0600.

## Configuration and trust

Trusted routing precedence is:

1. Package defaults: `config/defaults.json`
2. Global override: `~/.pi/agent/kor-pi.json`
3. Project override: nearest `.pi/kor-pi.json`, **only after explicit project scope, Pi project trust, and user approval**

Deterministic commands and standalone fusion use package/global routing and never load repository-controlled config automatically. The `subagent` tool can request project scope. Interactive use always displays the project agent/config sources for confirmation; a model/tool argument cannot bypass that dialog. Headless use rejects project-controlled resources unless the user set `KOR_PI_APPROVE_PROJECT_RESOURCES=1` in the host environment before launching Pi.

Configuration is strict: unknown fields/roles, malformed provider/model identifiers, unsupported thinking levels, invalid limits, and capability escalation are rejected before a child starts. Model and thinking may be changed. A tool override must be a subset of the package role ceiling.

Example global override:

```json
{
  "version": 1,
  "maxParallel": 3,
  "timeoutSeconds": 3600,
  "maxCorrections": 2,
  "roles": {
    "planner": {
      "model": "claude-agent-sdk/claude-fable-5",
      "thinking": "high"
    },
    "builder": {
      "model": "openai-codex/gpt-5.6-sol",
      "thinking": "xhigh"
    },
    "reviewer": {
      "tools": ["read", "grep", "find", "ls"]
    }
  }
}
```

Use `/kor-config` to edit the global override atomically, `/kor-routes` to inspect trusted resolved routes, and `/kor-doctor` to validate schema, trust source, capability ceilings, providers, and models.

The host remains the model selected by Pi settings or the current session. It displays results and can use focused templates; deterministic workflows do not depend on host-model compliance for stage ordering.

## Validate and develop

```bash
npm ci
npm test                  # typecheck + static contracts + behavioral tests + RPC discovery
npm run typecheck
npm run validate
npm run behavioral
npm run smoke
npm run integration:evidence
npm pack --dry-run
```

See `docs/ARCHITECTURE.md`, `docs/CONFIGURATION.md`, `docs/SECURITY.md`, and `docs/TESTING.md`.

## Uninstall

From the checkout:

```bash
npm run uninstall:global
```

The portable script resolves its own package root and removes that exact local package registration. Remove `~/.pi/agent/kor-pi.json` separately if you also want to delete personal routing overrides.
