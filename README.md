# kor-pi 3

`kor-pi` is a fusion-native global [Pi](https://github.com/earendil-works/pi) package. Every kor judgment command runs **two independent compute lanes plus a fresh attributed reducer**. Six specialist names are role contracts, not model identities. Raw host chat is not automatically fused; `/fusion`, focused role commands, and deterministic team workflows are.

> **Fuse judgment. Gate action.**

## Start here

After [installing kor-pi](#install-globally), open Pi in the project you want to work on:

```bash
cd path/to/your-project
pi
```

Then verify the routes and start a workflow:

```text
/kor-doctor
/coordinate Build a small, accessible task-list web app. Use plain HTML, CSS, and JavaScript; support add, complete, delete, and local persistence; add tests; keep the design responsive; and update the README with run instructions.
```

`/coordinate` is the recommended default for an end-to-end change. It investigates the repository, plans, creates an immutable failing acceptance gate, implements through one writer, reruns the unchanged gate, performs correctness and security reviews, applies bounded corrections, and updates documentation. The Mission Deck shows every phase while it runs.

New to the command set? Jump to [Choose a workflow](#choose-a-workflow) or [Build a basic app](#example-build-a-basic-app-from-scratch).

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
| scout | `fused-read` | Complementary breadth/depth investigations + anonymized reducer |
| planner | `fused-read` | Author → red-team → revise + anonymized reducer |
| builder | `gated-write` | ARCHITECT creates immutable RED gate; one BUILDER writer |
| reviewer | `fused-review` | Two strict reviews + non-downgrading envelope + anonymized reducer |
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
/fusion <task>                        # neutral worker briefs + anonymized reducer
/auto-validate <task>                 # fused plan + gated writer + claim verify
/parallel --agents scout,planner <task>
/debate --agents planner,security-reviewer --rounds 2 <topic>
/coordinate <implementation request>
/coordinate --plan-only <request>     # human plan checkpoint → .kor/plan-*.md
/coordinate --from-plan <file> <task> # resume from an approved plan
/kor-replay <run-dir>                 # re-render mission report from artifacts
/team
```

`/coordinate` is kernel-composed: complementary scout → generator-critic planner → workspace plan checkpoint → immutable RED gate → one writer (seeded corrections + learnings) → claim verification → code-computed changeset reviews → bounded corrections → fused documentation → final unchanged gate → durable `report.md`. Success requires gate exit 0, both authoritative envelopes `PASS` or `PASS WITH NOTES` with non-empty evidence and residual-risk assessment, no unresolved fix, and successful documentation.

The typed `subagent` tool returns fused logical roles in single, parallel, and chain modes. It exposes no lane/model/topology bypass.

## Choose a workflow

| Goal | Recommended command | Why |
|---|---|---|
| Build a feature or small app end to end | `/coordinate <request>` | Runs the complete discover → plan → gated build → review → docs pipeline |
| Make a tightly scoped, well-understood change | `/build <task and acceptance criteria>` | Creates a RED gate, gives write access to one lane, and verifies the unchanged gate |
| Understand an unfamiliar repository or bug | `/scout <question>` | Runs two read-only investigations and fuses the evidence |
| Produce an implementation plan only | `/plan <goal>` | Runs generator-critic planning and an anonymized fused plan without editing files |
| Compare approaches or make a decision | `/fusion <question>` | Neutral dual-lane briefs plus an anonymized attributed reducer |
| Get two raw opinions without merging | `/opinion <question>` | Preserves both independent answers for direct comparison |
| Investigate independent concerns concurrently | `/parallel --agents scout,planner <task>` | Runs multiple logical fusion cells under the physical concurrency budget |
| Stress-test a contentious design | `/debate --agents planner,security-reviewer --rounds 2 <topic>` | Runs bounded positions and rebuttals, then a fresh fused judge |
| Review an existing change | `/review <scope>` | Produces two strict reviews and a non-downgrading verdict envelope |
| Threat-model an existing change | `/security <scope>` | Applies the security/trust review contract without granting write access |
| Update documentation after code is settled | `/document <scope>` | Fuses two documentation assessments, then uses one documentation writer |
| Build with the gated writer loop only | `/auto-validate <task>` | Fused planning plus an immutable acceptance gate and bounded repair |

### Example: build a basic app from scratch

For a small app, use `/coordinate`; it already includes planning, implementation, testing, review, security review, and documentation.

```bash
mkdir tiny-tasks && cd tiny-tasks
git init
pi
```

```text
/kor-doctor
/coordinate Build a basic task-list web app in this empty repository. Use Vite, TypeScript, and vanilla DOM APIs. Users must be able to add, complete, filter, and delete tasks; persist tasks in localStorage; use the app with a keyboard; and use it at 375px width. Add unit tests for task state and persistence, add Bun scripts for dev/build/test, and document setup and usage. Do not add a backend or authentication. Completion requires the production build and all tests to pass.
```

What happens:

1. **Scout** maps breadth and depth with complementary lane briefs, then fuses evidence.
2. **Planner** authors, red-teams, and revises an evidence-based plan (workspace plan checkpoint under `.kor/`).
3. **Gate** is written and sealed before implementation; its baseline must be RED.
4. **Builder** creates the app and tests through the single writer lane; claim verification runs after a green gate.
5. **Gate** reruns unchanged until GREEN or the correction budget is exhausted.
6. **Reviewer + security reviewer** inspect the code-computed changeset with complementary adversarial/fidelity briefs.
7. **Documenter** updates the project instructions, followed by the final unchanged gate and durable `report.md`.

After completion, inspect the working tree and the artifact path shown by the Deck before committing:

```bash
git diff --stat
git diff
bun run test
bun run build
```

For a simpler no-build-tool prototype, replace the stack sentence with `Use one index.html, styles.css, and app.js with no dependencies.` For a decision before any files are changed, run `/fusion Should this app use vanilla TypeScript or React for these requirements?` and then include the decision in `/coordinate`.

### More sample workflows

**Investigate, then make a focused fix**

```text
/scout Find why completed tasks reappear after reload. Identify the responsible files and provide evidence; do not edit anything.
/build Fix completed-task persistence using the scout findings. Add a regression test. Completion requires the existing suite and the new test to pass.
/review Review the completed-task persistence diff and its tests.
```

**Explore product and security concerns in parallel**

```text
/parallel --agents scout,planner Investigate adding shareable task-list links. Cover current architecture, URL size limits, privacy risks, and a minimal implementation plan. Do not edit files.
```

**Debate a consequential architecture choice**

```text
/debate --agents planner,security-reviewer --rounds 2 Should this local-only app add cloud sync now? Judge against complexity, privacy, operating cost, migration risk, and user value.
```

## KOR Mission Deck

Mission Deck is the default-on, phase-aware TUI for every kor command. It renders only typed kernel events: a stage timeline with duration/cost, model-first lane cards with plain-language activity trails, fusion receipts after anonymized reduction, gate lifecycle, both-lane review envelopes, retries, budgets, per-family cost, cancellation, and artifact paths. Fusion uses the familiar split screen; parallel and coordinate runs use responsive active-cell grids instead of unreadable six-column layouts.

```text
/kor-ui full       # rail + live cells + profile footer (default)
/kor-ui compact    # rail + footer
/kor-ui off        # line logs; execution and artifacts are unchanged
```

The Deck installs only in Pi TUI mode. Headless text degrades to safe line logs; JSON and RPC streams remain free of widget output. Tab cycles the focused active cell; **Ctrl+K** opens the focus overlay (full trail, preview, usage, artifacts). Escape remains the single command-level cancellation control and terminates the complete descendant tree. Preview text is redacted before rendering; streamed thinking is proof-of-life only and is never persisted by the Deck.

The footer is profile-forward while active (stage status, call budget, per-family cost split, tokens, elapsed, context) with the hint `⇥ focus · ^K inspect · esc cancel`, and recalls the last terminal result while idle. End-of-run panels render a structured mission report; durable `report.md` and `events.jsonl` remain in the private `/tmp/kor-pi-*` run directory. Replay a finished report with `/kor-replay <run-dir>`.

### What the TUI looks like

During `/coordinate`, the top rail shows completed, active, and waiting phases. Detailed panes are reserved for active lanes, while the gate digest, RED/GREEN state, call budget, review envelope, elapsed time, and cost stay visible.

![KOR Mission Deck showing a coordinate workflow with completed scout, plan, and build phases; active reviewer lanes; a sealed RED-to-GREEN gate; and review status](docs/images/mission-deck-coordinate.svg)

During `/fusion`, the independent ARCHITECT and BUILDER lanes appear side by side on wide terminals. The reducer is shown as its own phase rather than hidden behind completion.

![KOR Mission Deck showing side-by-side ARCHITECT and BUILDER lanes during a fusion workflow](docs/images/mission-deck-fusion.svg)

On a narrow terminal—or after `/kor-ui compact`—the Deck keeps only the two-line mission rail and telemetry.

![Compact KOR Mission Deck showing the active coordinate phase, gate state, and call budget](docs/images/mission-deck-compact.svg)

These representative screenshots are generated from the production `MissionDeck` renderer with deterministic typed events; terminal colors vary by Pi theme. Regenerate them after TUI changes with `bun run docs:screenshots`.

### Reading the Deck

| Mark | Meaning |
|---|---|
| `○` | Queued or waiting |
| `◌` | Starting; waiting for the first child event |
| `●` | Stage is running |
| `◆` | Lane is thinking/responding |
| `▶` | Tool activity |
| `✔` | Completed successfully at the authoritative stage/gate level |
| `↻` | Retrying or applying a bounded correction |
| `⛨` | Immutable gate and its digest |
| `⛔` | Failed or timed out |
| `⊘` | Cancelled/stopped |

A child marked `completed` has finished its process; it is not treated as `passed` until the relevant gate or review verdict says so. Press **Tab** to focus another active cell; **Ctrl+K** to inspect the focused lane. Press **Escape** to cancel the whole active workflow and its descendant processes.

## Kernel and artifacts

`package.json` exports one bootstrap: `extensions/kor-pi.ts`. The bootstrap registers all commands and the typed tool against one resolver and `extensions/kernel/index.ts`. Only the kernel creates model children, restores provider extensions, enforces physical concurrency and call budgets, controls one-writer access, seals gates, cancels descendants, and writes provenance.

Each focused/team run uses a private `/tmp/kor-pi-<run-id>/` (directory 0700; files 0600; sealed gates 0400). It contains `routes.json`, `calls.jsonl`, full lane outputs, fresh reduction, `provenance.json`, and `summary.json`. A failed or partial run is recorded as failed; one-lane output is never presented as fused success.

## Install globally

Requirements: Pi 0.81.1+, Bun 1.3.14+, Node 22.19+, `uv`, selected model authentication, and the `claude-agent-sdk-pi` package for shipped Anthropic routes.

```bash
git clone git@github.com:korallis/kor-pi.git
cd kor-pi
bun install --frozen-lockfile
bun run test
bun run install:global
```

> Use `bun run test`, not `bun test`: the latter invokes Bun's test runner directly and skips kor-pi's typecheck, static validation, and RPC smoke gates.

The installer records this checkout's resolved absolute path in `~/.pi/agent/settings.json`. Restart Pi or run `/reload`, then `/kor-doctor`.

## Configuration and trust

Configuration schema version 2 has exactly `sota` and `workhorse`. Role overrides may reduce tools and tune lane/reducer thinking; `roles.*.model` is invalid. See [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

Project config is ignored by default. Approved project config can select a profile, lower thinking, and reduce tools. It cannot redefine models, provider families, topologies, the writer/reducer lane, budgets, or the fusion requirement. Headless project resources require user-set `KOR_PI_APPROVE_PROJECT_RESOURCES=1`.

Reviewers retain shell for non-destructive checks, but shell is not a sandbox. Builder/documenter are the only writer topologies, and only the BUILDER lane receives write/edit. See [docs/SECURITY.md](docs/SECURITY.md).

## Develop and verify

```bash
bun install --frozen-lockfile
bun run test
bun run docs:screenshots   # regenerate README TUI images after renderer changes
bun pm pack --dry-run
bun audit
bun run live:validate      # opt-in provider-backed matrix
```

The authoritative implementation contract is [docs/fusionspec.md](docs/fusionspec.md). Architecture, configuration, test evidence, provenance, and release history are in `docs/` and `CHANGELOG.md`.

## Uninstall

```bash
bun run uninstall:global
```

The portable script resolves its own checkout; it contains no user-specific path.
