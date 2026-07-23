# Configuration

## Trusted precedence

Routing is merged in this order:

1. `config/defaults.json`
2. `~/.pi/agent/kor-pi.json`
3. Nearest ancestor `.pi/kor-pi.json`, only with explicit project scope, Pi project trust, and approval

Deterministic `/parallel`, `/debate`, `/coordinate`, and standalone fusion load only package/global routing. They do not silently cross the repository trust boundary. Project config is available through the typed `subagent` tool when project scope is explicitly selected.

Top-level values use the latest approved value. Each `roles.<name>` route merges independently.

## Strict schema

```json
{
  "version": 1,
  "maxParallel": 4,
  "timeoutSeconds": 3600,
  "maxCorrections": 2,
  "roles": {
    "builder": {
      "model": "provider/model-id",
      "thinking": "high",
      "tools": ["read", "write", "edit", "bash", "grep", "find", "ls"]
    }
  }
}
```

Rules:

- `version` is `1`.
- `maxParallel` is an integer from 1 through 8.
- `timeoutSeconds` is an integer from 60 through 7200; the shipped default is one hour.
- `maxCorrections` is an integer from 0 through 5; the shipped default is 2.
- Roles are exactly `scout`, `planner`, `builder`, `reviewer`, `documenter`, and `security-reviewer`.
- Model names use `provider/model` syntax.
- Thinking is `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, or `max`.
- Tools are selected from Pi's built-in read/write/edit/shell/search tools.
- Unknown fields and duplicate tools are rejected.

## Capability ceilings

Trusted agent definitions establish maximum tools. Config may omit tools or specify a subset. It may never add a capability not present in that role's package definition.

Examples:

- Reducing reviewer to `read`, `grep`, `find`, and `ls` is valid.
- Adding `write` to reviewer is rejected.
- Adding `bash` to scout or planner is rejected.
- A project agent with capabilities above the package role ceiling is rejected even after project approval.

This is enforced before spawning a child. It is not left to role-prompt compliance.

## Project trust behavior

Project agents and config are repository-controlled. Under `agentScope: "user"`, they are ignored. With `project` or `both` scope:

1. Pi must report the project as trusted.
2. Interactive mode displays exact project agent/config paths and always asks for confirmation; no tool parameter can bypass it.
3. Headless mode fails closed unless the user launched Pi with `KOR_PI_APPROVE_PROJECT_RESOURCES=1`.
4. Strict schema and capability-ceiling validation still apply after approval.

Approval authorizes use of valid project routing; it does not bypass tool ceilings.

## Fusion routing

Standalone fusion resolves:

- ARCHITECT from `roles.planner`
- BUILDER from `roles.builder`

Explicit fusion model flags take highest precedence. Fusion thinking defaults to each route's thinking value unless explicitly overridden for the session.

## Safe routing guidance

- Use fast models for reconnaissance and straightforward documentation.
- Use independent model families for implementation and adversarial review where practical.
- Keep a coding-specialized model on builder.
- Do not add shell to scout/planner.
- Reviewers retain shell only to execute non-destructive tests; shell is not a sandbox.
- Reduce parallelism for strict provider limits.
- Treat timeout as per child, not whole workflow.

`/kor-config` validates before atomically writing the global file with mode 0600. `/kor-routes` shows trusted resolved values. `/kor-doctor` checks schema, capability ceilings, trust source, providers, and models.
