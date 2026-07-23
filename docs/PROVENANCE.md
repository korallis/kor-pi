# Provenance and reuse

`kor-pi` deliberately consolidates proven local workflows rather than inventing a new role taxonomy.

- The six-role team starts from `/Users/leebarry/pi-workflows/.pi/agents/`: `scout.md`, `planner.md`, `builder.md`, `reviewer.md`, `documenter.md`, and `red-team.md`. The prompts were hardened with explicit evidence contracts, verdicts, write boundaries, and correction semantics. `red-team` is exposed as the clearer `security-reviewer` role while retaining its adversarial security purpose.
- Team/chain concepts and configuration needs were informed by `/Users/leebarry/pi-workflows/extensions/agent-team.ts`, `agent-chain.ts`, `teams.yaml`, and `agent-chain.yaml`. The old `@mariozechner/*` runtime code was not copied because it targets an earlier Pi API.
- The subprocess tool begins with Pi 0.81.1's official `examples/extensions/subagent` implementation and retains its single, parallel, chain, streaming, result rendering, project-agent confirmation, and usage accounting behavior. kor-pi adds package agents, merged routing, thinking levels, clean-room flags, explicit provider loading, configurable concurrency, and timeouts.
- `extensions/fusion-harness/` is vendored from `/Users/leebarry/fusion-harness/extensions/fusion-harness/`. Its workflow and prompt assets are preserved; provider defaults/imports were adapted for the installed Pi and Claude Agent SDK environment, and two strict TypeScript annotations were added.

This mapping should be updated when upstream local sources are refreshed.
