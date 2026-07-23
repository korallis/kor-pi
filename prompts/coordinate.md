---
description: "Internal reference for the deterministic coordinate state machine (not exported as a prompt command)"
---
INTERNAL REFERENCE ONLY. The extension-owned `/coordinate` handler receives:

$ARGUMENTS

The host must not reproduce this protocol with ad-hoc `subagent` calls. The handler enforces:

1. Stateless scout reconnaissance.
2. Independent planner-route and builder-route planning with read-only tools.
3. Fresh planner-route critical fusion.
4. Immutable `uv` gate creation and digest sealing before builder modification; baseline must be RED.
5. Builder implementation followed by the same sealed gate.
6. Independent correctness and security reviews in parallel with strict JSON contracts.
7. Bounded correction with the same gate rerun after every builder round.
8. Documentation only after gate and both reviews pass.
9. A final integrity check, final gate, and `summary.json`.

Completion requires gate exit 0, evidence-bearing reviews of `PASS` or `PASS WITH NOTES` (non-empty evidence and residual risk), and successful documentation. Child failure, gate-harness failure, tampering, malformed review, empty evidence, `FAIL`, cancellation, or correction-cap exhaustion fails closed. Authoritative completion criteria: `docs/fusionspec.md` §10.6.
