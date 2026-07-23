# kor-pi 3.0.1 terminal QA

Verified: 2026-07-23
Repository HEAD: `9cc3b754ea6bcd6ac4f0d46bdc22de9910b32b0c`
Verdict: **PASS**

## Environment

- Pi `0.81.1`
- Node `v26.5.0`
- uv `0.11.29`
- Global package: `/Users/leebarry/Projects/kor-pi`
- Test directory: `/tmp/kor-pi-terminal-qa` (unrelated to the package checkout)

## Automated and distribution checks

- Local `npm test`: PASS — typecheck, static validation, 29 behavioral tests, 22-resource RPC discovery.
- `npm pack --dry-run`: PASS.
- Public HTTPS clone from `https://github.com/korallis/kor-pi.git`: PASS.
- Fresh-clone `npm ci`, `npm test`, and `npm pack --dry-run`: PASS at version `3.0.1`, commit `9cc3b75`.

## Real terminal/TUI checks

Pi was started in a real pseudo-terminal through tmux from `/tmp/kor-pi-terminal-qa` with `pi --no-session`.

1. Startup displayed both `claude-agent-sdk-pi` and `kor-pi.ts` as loaded extensions: PASS.
2. `/kor-doctor`: PASS for schema, trust boundary, both SOTA routes, both workhorse routes, and cross-family validation.
3. `/kor-routes`: PASS; all six role topologies and capability ceilings displayed.
4. `/kor-profile workhorse`: PASS; subsequent routes resolved `xai/grok-4.5:high` and `openai-codex/gpt-5.6-terra:high`.
5. Workhorse `/fusion` read `README.md` and `sample.txt`, correctly returned title `Terminal QA Toy` and three lines: PASS.
   - Artifacts: `/tmp/kor-pi-mrxk32as-09e5af62-F2MM3i`
   - `summary.json.ok=true`, three successful calls, no failures.
   - `calls.jsonl` proves Grok 4.5 and Terra workers plus a fresh Grok reducer.
6. `/kor-profile sota`: PASS; resolved `claude-agent-sdk/claude-fable-5:xhigh` and `openai-codex/gpt-5.6-sol:xhigh`.
7. SOTA `/scout` correctly read both toy files and preserved attributed consensus/divergence output: PASS.
   - Artifacts: `/tmp/kor-pi-mrxk3os8-3891e0b6-qnElzr`
   - `summary.json.ok=true`, three successful calls, no failures.
8. `/kor-profile nonsense`: PASS (negative test); displayed `Unknown profile 'nonsense'. Valid profiles: sota, workhorse` without terminating Pi.
9. `/team`: PASS; displayed deterministic and focused workflow command help after the negative test.

## GitHub distribution

- Repository visibility: public.
- Public clone URL: `https://github.com/korallis/kor-pi.git`.
- Public clone resolved the same tested HEAD and package version.

## Gaps

No functional gaps or P0/P1/P2 defects were observed in this terminal smoke and distribution pass.
