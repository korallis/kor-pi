# Security model

## Trust boundaries

Pi packages and extensions execute with the host account's permissions. Install only reviewed source.

Package agents and global user overrides are trusted user-controlled inputs. Project agents and `.pi/kor-pi.json` are repository-controlled. They are ignored by default and require explicit project scope, Pi project trust, and approval. Interactive confirmation cannot be disabled by a model/tool parameter. Headless project scope fails closed unless the user set `KOR_PI_APPROVE_PROJECT_RESOURCES=1` before launching Pi.

Strict schema validation rejects unknown fields/roles, malformed routes, unsupported values, and invalid bounds. Trusted package agent tools define capability ceilings. Global or project routing may reduce tools but cannot add `write`, `edit`, `bash`, or any other capability beyond the role ceiling. Project agent definitions are capped against the corresponding package role.

Model providers receive task prompts, role prompts, and content agents read. Do not delegate repositories or data that a configured provider is not authorized to process.

## Isolation and limits

Children do not load prior sessions, ambient context files, skills, or unrelated extensions. Required provider extensions are restored explicitly. Process groups are terminated on timeout or cancellation. Parallelism, correction count, task count, output handoff, and per-child runtime are bounded.

Scout and planner have no `bash`, `write`, or `edit`. Reviewer and security reviewer retain `bash` so they can run non-destructive tests. **Bash is not a sandbox**: review roles can execute commands with the host account's authority. Tool allowlists reduce accidental behavior but do not provide operating-system isolation. Use a VM/container or Pi's sandbox tooling when untrusted code requires stronger confinement.

Builder and documenter can modify repository files. Deterministic parallel rejects overlapping write-capable roles. Coordinate runs writers sequentially and runs the documenter only after the immutable gate and independent reviews pass.

## Immutable gate boundary

Coordinate and standalone `/auto-validate` create `gate.py` in their private run directory before the builder starts. The parent records a SHA-256 digest and changes the authoritative file to mode 0400. Before and after every execution the digest is verified, and `uv` runs a new random private snapshot rather than the disclosed path. Tampering, missing `uv`, timeout, or cancellation fails as a harness/integrity error rather than being blamed on the builder. Every correction and the final documented state use the same authoritative bytes. Gate output alone is insufficient: success also requires semantically validated correctness and security contracts.

The validator is model-generated code executed through `uv`. Its prompt requires deterministic, local-only, non-destructive checks, but users should still treat generated gates as code running with their account permissions. Artifacts preserve the exact gate and outputs for audit.

## Artifact handling

Run directories and files are private by default but can contain repository paths, snippets, model output, command output, and usage metadata. Persistent fusion sessions use separate hashes of the canonical repository path and complete provider/model identity plus the role to prevent collisions; session roots are mode 0700 and manifests mode 0600. They are excluded from the package and must be inspected before sharing. No credentials or transcripts should be committed.

## Operational recommendations

- Review package changes before installation or updates.
- Keep provider credentials in supported credential stores, never config files.
- Use least-privileged cloud, GitHub, and repository credentials.
- Decline project-agent/config approval in unfamiliar repositories.
- Inspect `git diff` before commits or deployment.
- Run dependency, secret, and policy scanning appropriate to the target repository.
- Treat subagent conclusions as untrusted until supported by code and test evidence.
- Use OS-level isolation for genuinely untrusted build/test commands.

Report vulnerabilities privately to the maintainer with reproduction steps and affected version. Never include live credentials, private model transcripts, or customer data.
