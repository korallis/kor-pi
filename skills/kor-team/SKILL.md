---
name: kor-team
description: "Orchestrates significant coding work through kor-pi scout, planner, builder, reviewer, documenter, and security-reviewer subagents. Use for multi-file features, risky refactors, repository audits, architectural decisions, or work needing independent validation."
---
# kor-pi Team Orchestration

Prefer the extension-owned workflows because they enforce stage ordering and persist evidence independently of host-model compliance.

## Deterministic delivery

Use `/coordinate <task>` for significant implementation:

1. Scout gathers repository facts and validation commands.
2. Planner and builder routes independently plan with read-only tools.
3. A fresh planner-route agent fuses the plans.
4. A validator designs an immutable acceptance gate before builder edits; baseline must be RED.
5. Builder implements and the same gate runs.
6. Reviewer and security-reviewer inspect the actual tree independently in parallel.
7. Failed structured verdicts return to builder under a bounded correction cap; the same gate reruns.
8. Documenter runs only after gate and reviews pass.
9. The final gate and `summary.json` establish completion evidence.

`PASS` and `PASS WITH NOTES` are accepted review verdicts. Missing/malformed evidence, child failure, review `FAIL`, gate failure, or cap exhaustion closes the run as failed.

Use `/parallel` for independent fan-out. More than one write-capable role is rejected because participants share a working tree. Use `/debate` for bounded rebuttals followed by a fresh read-only planner-route judge.

## Focused delegation

For small work, use `/scout`, `/plan`, `/build`, `/review`, `/security`, or `/document`, or call the typed `subagent` tool directly. Package/global scope is the safe default. Project agents/config require explicit project scope, Pi project trust, and approval; capability ceilings still apply.

`/team` remains a compatibility prompt protocol for custom composition. The host must inspect its subagent evidence and never convert missing evidence into a pass.

## Other commands

- `/fusion <task>` — two read-only routed opinions followed by one critical merge
- `/opinion <task>` — compare routed opinions without merging
- `/auto-validate <task>` — standalone immutable gate/build/correction loop
- `/kor-routes` and `/kor-doctor` — inspect routing, trust source, capabilities, providers, and models
