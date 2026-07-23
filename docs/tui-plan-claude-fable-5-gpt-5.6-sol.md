# Kor Mission Deck — kor-pi TUI Implementation Plan

**Status:** Canonical implementation plan for the kor-pi default TUI. Complements `docs/fusionspec.md` — the Deck renders what the kernel does; it changes no routing, trust, or fusion semantics.
**Provenance:** Fused from two independent candidates — ARCHITECT (`claude-fable-5`) and BUILDER (`gpt-5.6-sol`) — with every repository and line-number claim re-verified against this checkout before adoption.
**Target:** kor-pi 3.x at `extensions/kor-pi.ts` bootstrap + `extensions/kernel/`.

---

## 1. Problem (grounded)

kor-pi 3 runs up to six fused stages and a dozen model children per `/coordinate`, but renders almost nothing while doing it: `extensions/commands.ts` reports via `ctx.ui.notify`, `ctx.ui.setStatus`, and one plain custom message per run (`notifyResult`, commands.ts:75-76) — no live view, no custom panels, no footer, no widget. A user watching a 10-minute coordinate run sees a status line and silence.

The source fusion-harness proves the standard to exceed: a `TwoCol` layout primitive with narrow-terminal stacking (fusion-harness.ts:95-97, 380-390), a live proof-of-life widget streaming each agent's thinking (fusion-harness.ts:165, 1590), a replaced telemetry footer (fusion-harness.ts:1294), per-role colors (fusion-harness.ts:123), discriminated panel payloads (fusion-harness.ts:187-200), and an Escape tap that cancels the whole run (fusion-harness.ts:1646). But that TUI assumes exactly two agents in one phase. kor-pi's unit is the fusion **cell** (2 lanes + fresh reducer) inside a **pipeline** with gates, envelopes, budgets, retries, and correction rounds. A six-column copy of the harness would be both unreadable at ordinary widths and untrue to the topology.

Two structural facts make this cheap to do correctly:

1. `extensions/kernel/index.ts` is the single spawn/gate/reduce owner (fusionspec §8), with typed result shapes already defined at kernel/index.ts:24-50 (`Usage`, `LaneResult`, `PairResult`, `FusedResult`, `ReviewEnvelope`, `ReviewResult`, `GateResult`) and a physical call budget in `reserve()` (kernel/index.ts:271-274). Every fact the TUI needs already flows through one file.
2. Children already run with `--mode json` (kernel/index.ts:291), so a live JSONL event stream is on stdout today. The kernel's parser currently consumes only `message_end` (kernel/index.ts:313-323); consuming the full stream is a parser extension, not a respawn redesign.

**Goal:** you always know what's going on — every child visible within one render tick of spawning, every state transition rendered, nothing silent — loaded by default with zero flags.

## 2. Design principles

1. **The TUI is a view over kernel truth.** It subscribes to typed kernel events; it never computes state of its own. Anything it displays must be derivable from what the kernel actually did (`calls.jsonl`, artifacts, usage ledger). A renderer bug can therefore mislead layout, never facts.
2. **Truthful status semantics.** `completed` means the child process ended; `passed` means the gate or verdict contract passed. A builder can be completed while the gate is failed. Missing output, missing gate evidence, or an unparseable verdict never renders as PASS — the Deck fails visible exactly where the kernel fails closed.
3. **No silent states.** spawn, stream, tool call, reduce, retry, degrade, seal, gate run, envelope, correction round, budget, cancel — each has a visible rendering. A child with no output yet is labelled `starting`/`thinking`, never blank; a stale stream renders `no event for Ns` and is not declared hung until timeout or exit confirms it.
4. **Default-on, gracefully degradable.** Registered unconditionally in the bootstrap; `/kor-ui full|compact|off` plus automatic non-TTY fallback to line logs. Text, JSON, and RPC modes stay free of TUI output.
5. **Width discipline.** Every emitted line fits the terminal (port `fitLines`/`truncateToWidth`; pi throws on over-wide lines — fusion-harness.ts:373-375). Icon + text for every state, never color alone, so monochrome terminals stay readable.
6. **UI is best-effort; execution is not.** A Deck render failure never stops a workflow. Subscriber errors are isolated; the kernel does not await the renderer.
7. **Fail visible.** Retries, fail-closed, partial `/opinion`, budget exhaustion, and Escape all render loudly with the run's artifacts path.

## 3. Architecture

```
extensions/
├── kor-pi.ts            # bootstrap: + registerMissionDeck(pi) (default-on)
├── kernel/index.ts      # + emit(KorEvent) at the single spawn/gate/reduce tap points
│                        # + JSONL parser extended to message_update / tool_execution_*
└── tui/
    ├── events.ts        # KorEvent union + payload types (reuses kernel types)
    ├── layout.ts        # TwoCol, fitLines, role/lane colors — ported from fusion-harness
    ├── deck.ts          # live widget driver: rail + cells + multiplex/focus (ctx.ui.setWidget)
    ├── footer.ts        # profile-forward telemetry footer (ctx.ui.setFooter)
    └── panels.ts        # final custom-message panels per command kind
```

### 3.1 One tap point

`kernel/index.ts` already owns every child, gate, reducer, and budget (sole spawner per fusionspec §8). It gains a single `emit(event: KorEvent)` callback; the Deck subscribes at registration. No other module may emit (enforced by a static grep gate in tests). `tui/` contains no spawn, no session, and no artifact writes.

### 3.2 Kernel streaming upgrade

The current `parse()` reads only `message_end` for final text and usage. To power live rendering it additionally consumes, per line:

- `message_update` — throttled thinking/text deltas → `lane-stream` events (proof of life)
- `tool_execution_start|update|end` — current safe tool label → `lane-tool` events
- `agent_settled` — settlement heartbeat

Usage is still counted **once**, from `message_end` only — deltas never touch the ledger, so streamed and completed messages cannot double count. Malformed JSON lines are skipped exactly as today.

### 3.3 Event contract (`events.ts`)

A discriminated union carrying existing kernel types — no parallel shape definitions:

```
run-start        (runId, workflow, profile, pair, budget {maxWorkflowCalls, maxParallel}, artifactsDir)
stage-start      (stage, role, topology: cell | pair | writer | gate)
lane-spawn       (stage, lane, role, model, thinking, tools, attempt, callId)
lane-stream      (callId, thinkingDelta | textDelta — throttled, redacted preview)
lane-tool        (callId, toolLabel, phase: start | update | end)
lane-done        (callId, LaneResult summary: exitCode, durationMs, Usage)
lane-retry       (callId, attempt)
reduce-start / reduce-stream / reduce-done
gate-sealed      (digest)
gate-run         (round, baseline | final, RED | GREEN, exitCode)
envelope         (ReviewEnvelope: verdict, laneVerdicts, severity counts)
writer-round     (round, corrections)
budget           (used, max)
stage-done       (stage, ok)
run-cancelled    (reason)
run-done         (ok, partial, summary totals)
```

Every event carries `runId`, an ISO timestamp, and a monotonic sequence number, making recorded streams deterministic test fixtures. Payload previews are redacted (§7.4) before emission.

### 3.4 Renderer state machine

`deck.ts` mirrors events into per-stage/per-lane structs keyed by `callId`; renders on event, coalesced through a 250 ms throttle (≤ ~4 fps under token storms); an elapsed-time timer runs **only while a run is active**. `WIDGET_FLOW_LINES = 8` streaming lines per column (harness-proven). Rendered blocks are cached by `(width, stateVersion)`; theme change invalidates the cache.

## 4. The three levels

### L1 — Pipeline Rail (top line of the widget, every kor command)

```
KOR·sota ▸ scout ✔ ▸ planner ✔ ▸ gate ⛨#a1b2✔RED ▸ build ●r2 ▸ review ◐ ∥ security ◐ ▸ docs ○ │ calls 23/64 · $1.84 · 04:12
```

### Status vocabulary (icon + text, everywhere)

| Glyph | Rail meaning | Cell/agent meaning |
|---|---|---|
| `○` | stage pending | queued |
| `◌` | — | starting (spawned, no event yet) |
| `●` | stage running | running |
| `◆` | — | thinking (deltas flowing) |
| `▶` | — | tool executing (label shown) |
| `◐` | one lane done | waiting on sibling |
| `✔` | fused / green | completed / passed |
| `↻` | retrying | retrying (attempt 2) |
| `⛔` | failed, fail-closed | failed / timed out |
| `⊘` | run stopped | cancelled |
| `⛨` | gate (with `#digest` and RED/GREEN) | — |

A countdown badge appears when time or call budget drops below 20% (`budget` events against `maxWorkflowCalls`).

### L2 — Cell View (the split screen, generalised)

Live ARCHITECT | BUILDER columns via `TwoCol` (lane colors, streaming thinking as proof-of-life, per-column tokens/cost, current tool label). When both workers finish, columns collapse to one-line summary strips and the **reducer streams full-width** — reduction is a first-class visible phase, not a pause. Completion renders provenance chips from `provenance.json`: `consensus 9 · divergence 3 kept · 1 discarded · retries 0`.

### L3 — Multiplex + Focus

Concurrent cells (review ∥ security in `/coordinate`, `/parallel` fan-out) render as a compact grid — side-by-side at ≥140 cols, stacked otherwise. Only active cells get detailed panes; waiting and completed cells collapse to one status line each. `tab` cycles focus via `ctx.ui.onTerminalInput` — the focused cell expands to full L2, others collapse. Escape keeps the existing contract (commands.ts:88 already taps it): tap → abort → `⊘ STOPPED` panel with the artifacts path.

### Responsive tiers

| Width | Layout |
|---:|---|
| ≥140 | Rail + cell grid side-by-side; detailed active cells |
| 100–139 | Rail + one detailed active cell; other cells as compact rows |
| 70–99 | Rail + stacked columns (TwoCol stacking mode) + compact roster |
| <70 | Rail condensed to one line + single active-lane status line |

## 5. Final panels (`panels.ts`)

One discriminated payload kind per command, carried on the existing `customType: "kor-pi"` message (commands.ts:76) — the harness `FhDetails` pattern (fusion-harness.ts:187-200) generalised:

| Command | Panel |
|---|---|
| `/opinion` | Harness compare panel ported; one-lane failure renders survivor + `partial — not success` band |
| `/fusion` + focused roles (`/scout` `/plan` `/review` `/security` `/document`) | Cell panel: fused markdown, lane summary strips, provenance chips |
| `/parallel` | Cell-summary row per role, fused answers beneath, `⛔ fail-closed` bands on failed cells |
| `/debate` | Round timeline of participant chips + judge cell with dissent called out |
| `/build`, `/auto-validate` | Builder report \| gate output side-by-side under PASS/FAIL + gate lifecycle strip: `designed → sealed #digest → baseline RED ✔ → round N → GREEN` |
| `/coordinate` | Mission summary: stage cards with per-stage cost/tokens (totals must equal `calls.jsonl`), envelope chips (`BLOCKER 0 · HIGH 1 · non-downgrade ✔`), correction rounds, final verdict |

Envelope chips always reflect the authoritative `ReviewEnvelope`, never reducer prose.

### Footer (`footer.ts`, always installed in TUI mode)

Active — profile first, because the pair is kor-pi's most important live fact:

```
⚡ sota  fable-5:xh + sol:xh · run kor-pi-8f2a · 3 children · 23/64 · $1.84
```

Idle — last-run recall instead of dead space:

```
⚡ sota · ready · last coordinate PASS 2m ago
```

The footer subscribes to the same event stream, disposes its listener on shutdown, and is theme-aware like the harness footer (fusion-harness.ts:1294).

## 6. Modes and degradation

- `/kor-ui full` (default) · `compact` (rail + footer only) · `off` (line logs). Mode changes take effect next render tick and are recorded in the run's `routes.json` UI field for provenance.
- `session_start` installs footer/widget only when `ctx.mode === "tui"`. Non-TTY/headless auto-selects line logs: one line per event class, same truth, no widget. JSON/RPC output remains untouched.
- The Deck adds no dependencies beyond `@earendil-works/pi-tui`, never takes the alternate screen, and leaves raw chat rendering untouched.

## 7. Lifecycle, performance, and safety

### 7.1 Widget lifecycle

Created on `run-start`; updated via store notifications; removed on settle (`run-done`/`run-cancelled`), replaced by one compact last-run line; the full completion panel lives in the transcript (durable), and the run remains in artifacts (authoritative).

### 7.2 Resource hygiene

Every timer, terminal-input tap, and subscription is disposed on success, failure, cancellation, `session_shutdown` (commands.ts already aborts active runs there), and extension reload. No orphan redraw loops; a leak test asserts zero live handles after each terminal path.

### 7.3 Performance

Render on events through the 250 ms coalescing throttle; cache rendered lines by width + state version; `invalidate()` on theme change; cap visible output lines per cell — complete content lives in artifacts, not scrollback.

### 7.4 Safety

Streamed thinking is shown live as proof of life (the harness precedent — fusion-harness.ts:165) but is **ephemeral**: previews pass a secret-pattern redactor (tokens, cookies, authorization headers, env-like `KEY=value`) before rendering, and streamed thinking/text deltas are never persisted to artifacts. `calls.jsonl` and stage artifacts remain the durable record, exactly as today. Raw prompts are never rendered.

## 8. Phased delivery (each phase has a mechanical gate)

| Phase | Scope | Gate |
|---|---|---|
| **A** | `events.ts` + kernel `emit()` at all tap points + kernel parser upgrade (`message_update`/`tool_execution_*`) + `footer.ts` + recorded-fixture harness (fake `pi` emitting controlled JSONL) | Mocked event stream → footer snapshots at 80/100/140 cols; every event type emitted exactly once per fixture run; usage totals identical with and without streaming (no double count); zero emits outside kernel (static check) |
| **B** | `layout.ts` port + `deck.ts` single-cell live view | `/fusion` shows lanes then reducer live; no over-wide line at any width (property test); child visible ≤250 ms after `lane-spawn`; no-output-yet renders `◌ starting`, stale stream renders `no event for Ns` |
| **C** | Pipeline Rail + `/coordinate` mission panel | Fixture coordinate run renders every stage transition; panel totals === `calls.jsonl` sums (test); gate strip shows sealed digest, baseline RED, rounds, final GREEN |
| **D** | Multiplex/focus + `/kor-ui` + non-TTY fallback + Escape | Parallel reviews render as grid; tab focus works; `off`/headless emits line logs; JSON/RPC output byte-identical to pre-Deck; Escape cancels the tree exactly once and renders STOPPED |
| **E** | Chips, gate strip, countdowns, partial/fail bands, idle footer + full snapshot suite | All §9 criteria green; `npm test` includes deterministic render snapshots from recorded event streams at 50/80/100/120/140/220 cols, including resize-mid-run and monochrome passes; leak test passes on every terminal path |

## 9. Acceptance criteria (gate-ready)

1. Deck registers by default in `extensions/kor-pi.ts` — no flag required; `/kor-ui` switches modes; non-TTY degrades to line logs; text/JSON/RPC modes are TUI-free.
2. Kernel is the only event emitter; `tui/` contains no spawn, no session, no artifact writes (static grep gate), and renders nothing not derivable from events.
3. Every kor command shows: rail + live cell(s) while running; discriminated final panel on completion; profile-forward footer throughout, including idle last-run state.
4. Proof-of-life: each spawned lane streams visibly within one 250 ms tick; no-output children render `starting`/`thinking`, never blank; stale streams render their age; retries render `↻`; fail-closed renders `⛔` with surviving artifacts listed.
5. Truthful semantics: `completed` and `passed` are rendered distinctly; a completed builder with a failed gate shows both facts; missing evidence never renders PASS.
6. `/coordinate` summary totals exactly equal `calls.jsonl`; usage counted once despite streaming; envelope chips reflect the authoritative envelope, never reducer prose.
7. No rendered line exceeds terminal width at 50/80/100/120/140/220 cols (snapshot + property tests); layout follows the §4 tier table; every state readable in monochrome (icon + text).
8. Escape cancels the whole tree exactly once and renders the STOPPED panel with the run artifacts path; no timer, listener, widget, or footer subscription survives any terminal path (leak test).
9. A thrown renderer error is isolated and logged; the underlying run completes and artifacts are intact (fault-injection test).
10. Docs updated: README (Deck section), ARCHITECTURE.md (event bus + view-over-truth), TESTING.md (snapshot suite), CONFIGURATION.md (`/kor-ui`).

## 10. Test strategy

- **Fixtures:** a fake `pi` executable emits controlled JSONL — incremental deltas, tool lifecycle, multi-turn usage, malformed lines, timeout, abort, missing final output — making every event-stream test deterministic and provider-free. Recorded real streams become snapshot inputs.
- **Unit:** event reducer transitions; usage aggregation (delta + final, no double count); redaction; layout tier selection; ANSI-safe width handling; cache invalidation.
- **Snapshot:** every command's live view and final panel at the six widths, color and monochrome, including partial/fail/cancelled variants.
- **Property:** no over-wide line for arbitrary content at arbitrary widths 50–220.
- **Integration:** existing test suite (`tests/*.test.mjs`) stays green untouched — the Deck changes no kernel semantics; new tests assert `emit()` coverage and accounting equality with `calls.jsonl`.
- **Fault injection:** renderer throws mid-run → run completes; leak assertions after success/failure/cancel/shutdown.

## 11. Non-goals and deferred

**Non-goals:** no mouse support; no alternate-screen takeover; no per-cell scrollback (artifacts are the record); no TUI-side state files; no rendering of raw prompts or secrets; no persistence of streamed thinking; no third-party TUI frameworks; no six-equal-column layout; no change to any fusionspec invariant (routing, trust, budgets, fail-closed).

**Deferred (explicitly out of this plan, candidates for a follow-up):** an interactive inspector overlay with tabs and key navigation, and `/kor-runs`/`/kor-artifacts` browsing commands. The Deck plus artifacts answers every operational question in real time; run archaeology can stay on disk until the Deck has proven its rendering contract.
