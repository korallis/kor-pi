# Provenance and compatibility

kor-pi 3 is derived from [disler/fusion-harness](https://github.com/disler/fusion-harness) and the original local `~/fusion-harness` workflows. The canonical architecture was independently designed/reviewed by Claude Fable 5 and GPT-5.6 Sol, then fused into `docs/fusionspec.md`.

Preserved fusion-harness contracts:

- Two independent ARCHITECT/BUILDER compute lanes
- `/opinion`, `/fusion`, `/auto-validate`, `/system-prompt`, `/thinking`, `/fh-reset`
- Fresh critical reduction with anonymized source attribution (order-swapped [SOURCE A]/[SOURCE B], re-attributed in provenance)
- Gate-first builder work and bounded correction
- Clean-room provider-specific Pi children
- Escape/process-tree cancellation
- Complete private artifacts and usage evidence
- Model/provider identity in route/session provenance

kor-pi extends those contracts to six role topologies and deterministic `/parallel`, `/debate`, and `/coordinate` composition. Version 3 deliberately replaces v2 per-role model routing with whole-pair `sota`/`workhorse` profiles and one shared kernel.

The Pi integration uses the official `@earendil-works/pi-*` 0.81.1 package API, one package bootstrap, extension commands, typed tools, project trust, model registry, and JSON/RPC discovery. No legacy `@mariozechner` imports remain.
