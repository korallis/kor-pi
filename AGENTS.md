# kor-pi contributor guidance

- Target the installed `@earendil-works/*` Pi API; do not introduce legacy `@mariozechner/*` imports.
- Keep the six role names stable because configuration and prompt workflows reference them.
- Preserve clean-room subagent execution (`--no-extensions --no-skills --no-context-files`) and explicit provider loading.
- Review-only agents must never receive `write` or `edit` tools.
- Keep workflow prompts evidence-oriented and bound correction loops.
- Update package docs and `scripts/validate.mjs` when changing exported commands/resources.
- Run `npm test` before claiming completion.
- Do not commit credentials, provider tokens, private model responses, or generated subagent transcripts.
