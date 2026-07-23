# KOR Mission Deck terminal QA

Verified: 2026-07-23T15:31:53Z  
Repository: `/Users/leebarry/Projects/kor-pi`  
Verdict: **PASS before release commit**

## Automated suite

- TypeScript strict typecheck: PASS.
- Fusion-native static validation, including default Deck and kernel stream mapping: PASS.
- Behavioral suite: 40/40 PASS across 14 files.
- Mission Deck coverage: event contract, fake/recorded JSONL, redaction, usage, fault isolation, leak disposal, responsive snapshots, property widths, monochrome, focus, 250 ms throttle, cancellation wiring, and cleanup.
- RPC smoke: 23 kor-pi commands/resources discovered from one bootstrap.
- `npm pack --dry-run`: PASS; five TUI modules and canonical plan present.
- `npm audit --omit=dev --audit-level=high`: 0 vulnerabilities.

## Global installation and unrelated-CWD checks

`npm run install:global` completed from this checkout. Global settings records the absolute package path `/Users/leebarry/Projects/kor-pi`.

From `/tmp`, global RPC discovered `/kor-ui`, `/coordinate`, `/fusion`, `/auto-validate`, and `/kor-doctor`; `/kor-ui compact` succeeded; `/kor-doctor` passed schema, trust boundary, all four profile routes, and active cross-family validation; no extension error was emitted.

Evidence: `/tmp/kor-mission-deck-global-rpc.jsonl`.

## Real pseudo-terminal startup

Pi was started globally from `/tmp` through macOS `script`, providing a real PTY. `/kor-ui` was submitted, followed by `/exit`.

- Process exit: 0.
- Stderr bytes: 0.
- Captured footer: `KOR · sota · ready · claude-agent-sdk/claude-opus-4-8 · ctx 0% · no-git`.
- This proves Mission Deck is default-loaded in TUI mode and its footer renders before any kor workflow.

Evidence: `/tmp/kor-mission-deck-tui.log`, `/tmp/kor-mission-deck-tui.stdout`, `/tmp/kor-mission-deck-tui.stderr`.

## Artifact evidence

Deterministic end-to-end artifact fixtures were regenerated:

- `/tmp/kor-pi-integrated-sota-mrxo4rzr`
- `/tmp/kor-pi-integrated-workhorse-mrxo4rzt`
- `/tmp/kor-pi-integrated-failure-retry-mrxo4rzu`

Each contains `routes.json` and `summary.json`; success/failure-retry evidence remains explicit. Existing provider-backed fusion runs remain indexed in `docs/TESTING.md`.
