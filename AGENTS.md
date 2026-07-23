# kor-pi contributor guidance

- `docs/fusionspec.md` is the authoritative kor-pi 3 contract.
- Target the installed `@earendil-works/*` Pi API; never add legacy `@mariozechner/*` imports.
- Preserve one package bootstrap and one shared kernel. No production module outside `extensions/kernel/` may create model children, reducers, provider sessions, gate loops, or call budgets.
- Keep exactly two whole-pair profiles (`sota`, `workhorse`) and six stable role contracts. Roles/frontmatter never own models or thinking.
- Preserve clean-room children, cross-family pair validation, retry-once/fail-closed judgment, non-downgrading review envelopes, one-writer locking, and immutable RED-baseline gates.
- Project config may select a profile and reduce tools/thinking only after explicit trust; it cannot redefine models, families, or topology.
- Update docs, static validation, behavioral tests, RPC smoke, and live evidence when changing commands or topology.
- Use Bun for dependency management. Run `bun install --frozen-lockfile`, `bun run test` (not `bun test`), `bun pm pack --dry-run`, and `bun audit` before release.
- Never commit credentials, provider tokens, private model responses, or generated model transcripts.
