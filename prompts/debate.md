---
description: "Internal reference for the deterministic debate state machine (not exported as a prompt command)"
---
INTERNAL REFERENCE ONLY. The extension-owned `/debate` handler receives:

$ARGUMENTS

It enforces unique read-only participants and bounded rounds. Round one runs independently. Every later participant receives paths to all complete prior-round artifacts and must read them before rebutting. A fresh read-only judge on the planner route reads every complete round artifact and returns a structured evidence-weighted verdict with steel-manned dissent and a reversible next step.

Participant failure, judge failure, malformed verdict, timeout, or cancellation fails closed. The host must not simulate the participants or silently vote by majority.
