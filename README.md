# kor-pi 3

`kor-pi` is a fusion-native global [Pi](https://github.com/earendil-works/pi) package. Every kor judgment command runs **two independent compute lanes plus a fresh attributed reducer**. Six specialist names are role contracts, not model identities. Raw host chat is not automatically fused; `/fusion`, focused role commands, and deterministic team workflows are.

> **Fuse judgment. Gate action.**

## Two profiles

| Profile | ARCHITECT lane | BUILDER lane | Thinking | Use |
|---|---|---|---|---|
| `sota` (default) | `claude-agent-sdk/claude-fable-5` | `openai-codex/gpt-5.6-sol` | xhigh / xhigh | Highest-quality planning and release work |
| `workhorse` | `xai/grok-4.5` | `openai-codex/gpt-5.6-terra` | high / high | Routine development and faster iteration |

The workhorse pair is Grok 4.5 plus Terra by default. It remains one of exactly two profiles and is never an automatic fallback from `sota`.

```text
/kor-profile                 # inspect the frozen pair
/kor-profile workhorse       # switch all future kor commands in this session
/kor-routes                  # pair + six topologies
/kor-doctor                  # active errors, inactive warnings
```

Startup/headless selection uses `--kor-profile sota|workhorse` or `KOR_PI_PROFILE`. Trusted `--architect`, `--builder`, `--architect-thinking`, and `--builder-thinking` flags take precedence. Every run records the selection and pair in private `routes.json`.

## Fusion-native roles

| Role | Trusted topology | Action rule |
|---|---|---|
| scout | `fused-read` | Two read-only investigations + fresh reducer |
| planner | `fused-read` | Two plans + evidence-based fresh reducer |
| builder | `gated-write` | ARCHITECT creates immutable RED gate; one BUILDER writer |
| reviewer | `fused-review` | Two strict reviews + non-downgrading envelope + reducer |
| security-reviewer | `fused-review` | Same, with security/trust contract |
| documenter | `fused-documentation` | Two assessments + fused plan + one documentation writer |

Models never belong to roles. Profiles atomically change both compute lanes everywhere.

## Commands

Focused topologies are extension handlers:

```text
/scout <task>      /plan <task>       /build <task>
/review <task>     /security <task>   /document <task>
```

Harness compatibility and deterministic workflows:

```text
/opinion <task>                       # two independent workers, no reducer
/fusion <task>                        # two workers + fresh reducer
/auto-validate <task>                 # fused plan + immutable gated writer
/parallel --agents scout,planner <task>
/debate --agents planner,security-reviewer --rounds 2 <topic>
/coordinate <implementation request>
/team
```

`/coordinate` is kernel-composed: fused scout → fused planner → immutable RED gate → one writer → unchanged gate → correctness/security dual reviews → bounded corrections → fused documentation assessment → one documentation writer → final unchanged gate. Success requires gate exit 0, both authoritative envelopes `PASS` or `PASS WITH NOTES`, no unresolved fix, and successful documentation.

The typed `subagent` tool returns fused logical roles in single, parallel, and chain modes. It exposes no lane/model/topology bypass.

## KOR Mission Deck

Mission Deck is the default-on, phase-aware TUI for every kor command. It renders only typed kernel events: a pipeline rail, live ARCHITECT/BUILDER cells, reducer progress, gate lifecycle, review envelopes, retries, budgets, usage, cost, cancellation, and artifact paths. Fusion uses the familiar split screen; parallel and coordinate runs use responsive active-cell grids instead of unreadable six-column layouts.

```text
/kor-ui full       # rail + live cells + profile footer (default)
/kor-ui compact    # rail + footer
/kor-ui off        # line logs; execution and artifacts are unchanged
```

The Deck installs only in Pi TUI mode. Headless text degrades to safe line logs; JSON and RPC streams remain free of widget output. Tab cycles the focused active cell. Escape remains the single command-level cancellation control and terminates the complete descendant tree. Preview text is redacted before rendering; streamed thinking is proof-of-life only and is never persisted by the Deck.

The footer is profile-forward while active (`sota · Fable + Sol · calls/cost/context`) and recalls the last terminal result while idle. Durable completion panels remain in transcript scrollback, and full evidence remains in private `/tmp/kor-pi-*` artifacts.

## Kernel and artifacts

`package.json` exports one bootstrap: `extensions/kor-pi.ts`. The bootstrap registers all commands and the typed tool against one resolver and `extensions/kernel/index.ts`. Only the kernel creates model children, restores provider extensions, enforces physical concurrency and call budgets, controls one-writer access, seals gates, cancels descendants, and writes provenance.

Each focused/team run uses a private `/tmp/kor-pi-<run-id>/` (directory 0700; files 0600; sealed gates 0400). It contains `routes.json`, `calls.jsonl`, full lane outputs, fresh reduction, `provenance.json`, and `summary.json`. A failed or partial run is recorded as failed; one-lane output is never presented as fused success.

## Install globally

Requirements: Pi 0.81.1+, Node 22.19+, `uv`, selected model authentication, and the `claude-agent-sdk-pi` package for shipped Anthropic routes.

```bash
git clone git@github.com:korallis/kor-pi.git
cd kor-pi
npm ci
npm test
npm run install:global
```

The installer records this checkout's resolved absolute path in `~/.pi/agent/settings.json`. Restart Pi or run `/reload`, then `/kor-doctor`.

## Configuration and trust

Configuration schema version 2 has exactly `sota` and `workhorse`. Role overrides may reduce tools and tune lane/reducer thinking; `roles.*.model` is invalid. See [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

Project config is ignored by default. Approved project config can select a profile, lower thinking, and reduce tools. It cannot redefine models, provider families, topologies, the writer/reducer lane, budgets, or the fusion requirement. Headless project resources require user-set `KOR_PI_APPROVE_PROJECT_RESOURCES=1`.

Reviewers retain shell for non-destructive checks, but shell is not a sandbox. Builder/documenter are the only writer topologies, and only the BUILDER lane receives write/edit. See [docs/SECURITY.md](docs/SECURITY.md).

## Develop and verify

```bash
npm ci
npm test
npm pack --dry-run
npm audit --omit=dev --audit-level=high
npm run live:validate        # opt-in provider-backed matrix
```

The authoritative implementation contract is [docs/fusionspec.md](docs/fusionspec.md). Architecture, configuration, test evidence, provenance, and release history are in `docs/` and `CHANGELOG.md`.

## Uninstall

```bash
npm run uninstall:global
```

The portable script resolves its own checkout; it contains no user-specific path.
