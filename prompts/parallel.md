---
description: "Internal reference for deterministic read-only fan-out (not exported as a prompt command)"
---
INTERNAL REFERENCE ONLY. The extension-owned `/parallel` handler receives:

$ARGUMENTS

It parses explicit participants, rejects duplicate or overlapping write-capable shared-cwd work, reduces every participant to read-only tools (including removal of `bash`), enforces task/concurrency bounds, propagates cancellation, persists one artifact per role, and emits `summary.json`.

The host must not simulate this behavior with parallel ad-hoc tool calls.
