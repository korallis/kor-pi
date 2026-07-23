# Kor Mission Deck — TUI Implementation Plan (ARCHITECT candidate)

**Status:** Implementation plan for the kor-pi default TUI. Complements `docs/fusionspec.md` (the Deck renders what the kernel does; it changes no routing, trust, or fusion semantics).
**Provenance:** ARCHITECT (claude-bridge/claude-fable-5) candidate; to be fused with the BUILDER candidate into the canonical plan.

---

## 1. Problem (grounded)

kor-pi 3.0 runs up to six fused stages and a dozen model children per `/coordinate`, but renders almost nothing while doing it: `extensions/commands.ts` reports via `ctx.ui.notify` and plain final text (commands.ts:78-100,177) — no live view, no custom panels, no footer, no widget. The source fusion-harness proves the standard we must exceed: a `TwoCol` layout primitive with narrow-terminal stacking (fusion-harness.ts:95-97,380-390), a live proof-of-life widget streaming each agent's thinking (fusion-harness.ts:165,1590), a replaced telemetry footer (fusion-harness.ts:1294), per-role colors (fusion-harness.ts:123), discriminated panel payloads (fusion-harness.ts:187-200), and an escape tap that kills the whole run (fusion-harness.ts:1646). But that TUI assumes exactly two agents in one phase; kor-pi's unit is the fusion **cell** (2 lanes + fresh reducer) inside a **pipeline** with gates, envelopes, budgets, and retries.

**Goal:** you always know what's going on — every child visible within one render tick of spawning, every state transition rendered, nothing silent — loaded by default with zero flags.

## 2. Design principles

1. **The TUI is a view over kernel truth.** It subscribes to typed kernel events; it never computes state of its own. Anything it displays must be derivable from what the kernel actually did (`calls.jsonl`, artifacts, usage ledger). A renderer bug can therefore mislead layout, never facts.
2. **Default-on, gracefully degradable.** Registered unconditionally in the bootstrap; `/kor-ui full|compact|off` plus automatic non-TTY fallback to line logs.
3. **No silent states.** spawn, stream, reduce, retry, degrade, seal, gate-run, envelope, budget, cancel — each has a visible rendering.
4. **Width discipline.** Every emitted line fits the terminal (port `fitLines`/`truncateToWidth` usage; pi throws on over-wide lines — fusion-harness.ts:373-375). Stacking below 100 cols; cell grid only at ≥140.
5. **Fail visible.** Retries, fail-closed, partial `/opinion`, budget exhaustion, and Escape all render loudly with the run's artifacts path.

## 3. Architecture

```
extensions/
├── kor-pi.ts            # bootstrap: + registerMissionDeck(pi) (default-on)
├── kernel/index.ts      # + emit(KorEvent) at the single spawn/gate/reduce tap points
└── tui/
    ├── events.ts        # KorEvent union + payload types (reuses kernel types)
    ├── layout.ts        # TwoCol, fitLines, role/lane colors — ported from fusion-harness §5
    ├── deck.ts          # live widget driver: rail + cells + multiplex/focus (ctx.ui.setWidget)
    ├── footer.ts        # profile-forward telemetry footer (ctx.ui.setFooter)
    └── panels.ts        # final custom-message panels per command kind
```

- **One tap point.** `kernel/index.ts` already owns every child, gate, reducer, session, and budget (sole spawner per fusionspec §8). It gains a single `emit(event: KorEvent)`; the Deck subscribes. No other module may emit.
- **Event contract (`events.ts`)** — discriminated union carrying existing kernel types (`LaneResult`, `PairResult`, `FusedResult.provenancePath`, `ReviewEnvelope`, `GateResult.digest/baseline/corrections`, `Usage` — kernel/index.ts:24-50):
  `run-start` (runId, profile, pair, budget) · `stage-start` (role, topology) · `lane-spawn` · `lane-stream` (throttled thinking/text delta) · `lane-done` (Usage) · `lane-retry` · `reduce-start/stream/done` · `gate-sealed` (digest) · `gate-run` (round, RED/GREEN) · `envelope` (verdict, severity counts) · `writer-round` · `budget` (used/max) · `stage-done` · `run-cancelled` · `run-done` (summary totals).
- **Renderer state machine** mirrors events into per-stage/per-lane structs; throttle 250 ms; `WIDGET_FLOW_LINES = 8` per streaming column (harness-proven).

## 4. The three levels

**L1 — Pipeline Rail** (top line of the widget, every kor command):
`KOR·sota ▸ scout ✔ ▸ planner ✔ ▸ gate ⛨#a1b2✔RED ▸ build ●r2 ▸ review ◐ ∥ security ◐ ▸ docs ○ │ calls 23/64 · $1.84 · 04:12`
Glyphs: `○` pending · `●` running · `◐` one lane done · `✔` fused/green · `↻` retrying · `⛔` failed (fail-closed) · `⊘` stopped. Countdown badge when time/budget <20%.

**L2 — Cell View** (the split screen, generalised): live ARCHITECT | BUILDER columns (lane colors, streaming thinking as proof-of-life, per-column tokens/cost); when both workers finish, columns collapse to summary strips and the **reducer streams full-width** — reduction is a first-class visible phase. Completion renders provenance chips from `provenance.json`: `consensus 9 · divergence 3 kept · 1 discarded · retries 0`.

**L3 — Multiplex + Focus:** concurrent cells (review ∥ security, `/parallel`) render as a compact grid (side-by-side ≥140 cols, stacked otherwise); `tab` cycles focus via `ctx.ui.onTerminalInput` — focused cell expands to full L2, others collapse to one status line. Escape keeps the harness contract: tap → `cancelRun` → `⊘ STOPPED` panel with artifacts path.

## 5. Final panels (`panels.ts`, one payload kind per command)

| Command | Panel |
|---|---|
| `/opinion` | Harness compare panel ported unchanged; one-lane failure renders survivor + `partial — not success` band |
| `/fusion` + focused roles | Cell panel: fused markdown, lane strips, provenance chips |
| `/parallel` | Cell-summary row per role, fused answers beneath, `⛔ fail-closed` bands on failed cells |
| `/debate` | Round timeline of participant chips + judge cell with dissent called out |
| `/build`, `/auto-validate` | Builder report \| gate output side-by-side under PASS/FAIL + gate strip: `designed → sealed #digest → baseline RED ✔ → round N → GREEN` |
| `/coordinate` | Mission summary: stage cards with per-stage cost/tokens (totals must equal `calls.jsonl`), envelope chips (`BLOCKER 0 · HIGH 1 · non-downgrade ✔`), correction rounds, final verdict |

**Footer (always):** `⚡ sota  fable-5:xh + sol:xh · run kor-pi-8f2a · 3 children · 23/64 · $1.84` — profile first; it is kor-pi's most important live fact.

## 6. Modes and degradation

- `/kor-ui full` (default) · `compact` (rail + footer only) · `off` (line logs). Non-TTY/headless auto-selects line logs. Mode changes take effect next render tick; recorded in `routes.json` UI field for provenance.
- The Deck adds no dependencies beyond `@earendil-works/pi-tui` and never takes the alternate screen; raw chat rendering is untouched.

## 7. Phased delivery (each phase has a mechanical gate)

| Phase | Scope | Gate |
|---|---|---|
| **A** | `events.ts` + kernel `emit()` at all tap points + `footer.ts` | Mocked event stream → footer snapshots at 80/100/140 cols; every event type emitted exactly once per mocked run; zero emits outside kernel (static check) |
| **B** | `layout.ts` port + `deck.ts` single-cell live view | `/fusion` shows lanes then reducer live; no over-wide line at any width (property test); child visible ≤250 ms after `lane-spawn` |
| **C** | Pipeline Rail + `/coordinate` mission panel | Toy coordinate renders every stage transition; panel totals === `calls.jsonl` sums (test) |
| **D** | Multiplex/focus + `/kor-ui` + non-TTY fallback + Escape | Parallel reviews render as grid; tab focus works; `off`/headless emits line logs; Escape kills tree and renders STOPPED |
| **E** | Chips, gate strip, countdowns, partial/fail bands + full snapshot suite | All §8 criteria green; `npm test` includes deterministic render snapshots from recorded event streams |

## 8. Acceptance criteria (gate-ready)

1. Deck registers by default in `extensions/kor-pi.ts` — no flag required; `/kor-ui` switches modes; non-TTY degrades to line logs.
2. Kernel is the only event emitter; `tui/` contains no spawn, no session, no artifact writes (static grep gate), and renders nothing not derivable from events.
3. Every kor command shows: rail + live cell(s) while running; discriminated final panel on completion; profile-forward footer throughout.
4. Proof-of-life: each spawned lane streams visibly within one 250 ms tick; retries render `↻`; fail-closed renders `⛔` with surviving artifacts listed.
5. `/coordinate` summary totals exactly equal `calls.jsonl`; envelope chips reflect the authoritative envelope, never reducer prose.
6. No rendered line exceeds terminal width at 80/100/140 cols (snapshot + property tests); columns stack <100, grid ≥140.
7. Escape cancels the whole tree and renders the STOPPED panel with the run artifacts path.
8. Docs updated: README (Deck section), ARCHITECTURE.md (event bus + view-over-truth), TESTING.md (snapshot suite), CONFIGURATION.md (`/kor-ui`).

## 9. Non-goals

No mouse support; no alternate-screen takeover; no per-cell scrollback (artifacts are the record); no TUI-side state files; no rendering of raw prompts or secrets; no third-party TUI frameworks; no change to any fusionspec invariant.
