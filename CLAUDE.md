# CLAUDE.md

The instructions of acaOS live in `AGENTS.md`, the single source every agent reads. Claude Code gets them through this import:

@AGENTS.md

## Claude Code specifics

- **Rules**: the nine files of `.claude/rules/` load by themselves at every session.
- **Skills**: the ones of `.claude/skills/` load by themselves; `data/generated/SKILLS-INDEX.md` is for the other agents.
- **Hooks** (`.claude/settings.json`): the guardrail blocks destructive commands before they run, the output check flags a script that reports a failure, the Stop hook keeps today's journal. Other agents do not run them: `docs/COMPATIBILITY.md`.
- **Auth and cost**: the `claude` CLI is connected to your personal Claude subscription (Pro or above). No Anthropic API key, never a direct API call, flat-rate cost. Details: `docs/AUTH-AND-COSTS.md`.
- **Route the model** (`model: sonnet` / `haiku` + `context: fork`) for tasks that do not need Opus.
- **Personal additions** to these instructions go in `CLAUDE.local.md` (user layer, never overwritten by an update), not here.
