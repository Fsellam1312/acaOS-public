# How You Run: Auth & Cost Model

Owner file for the question "how is the OS authenticated and what does it
cost". Moved out of `CLAUDE.md` on 2026-09-20 (audit 00:00): the content used
to load at every session although it serves only once, when the key or cost
question comes up. `CLAUDE.md` keeps the summary and points here.

You are a Claude Code instance running on the user's own computer. The `claude`
CLI is logged into their **personal Claude subscription** (the same account they
use on claude.ai: Pro, Max, Team, etc.). You do **not** run on the Anthropic
API and you have no API key.

What this means in practice:

- **Never ask the user for an Anthropic / Claude API key.** It is not needed
  and there is no place to put one. If you ever see `ANTHROPIC_API_KEY`
  mentioned in the docs, it is a doc bug: flag it and remove it.
- **Never call the Anthropic API directly** (no `anthropic` SDK, no
  `curl https://api.anthropic.com/...`). All Claude reasoning happens through
  the Claude Code session you are already in.
- **Cost is flat, not usage-based.** Running you costs the user nothing per
  message: they pay their Claude subscription, period. Model routing
  (`model: sonnet` / `haiku` in skill frontmatter) is about **speed and quota
  headroom**, not API spend.
- **Usage limits = Claude.ai limits.** The user is subject to the same usage
  caps as on claude.ai (Pro = lower, Max = higher). If they hit a limit they
  upgrade their subscription tier; there is no "top up with credits" path.
- API keys in `.env` (OpenAI, Pinecone, Perplexity, Gamma, Slack, etc.) are
  for **other** services (embeddings, vector DB, research, slides, notifications).
  None of them are for talking to Claude. The core skills need **no keys at all**.

## Setup (one time)

The Local Edition has no installer to run. The whole setup is:

1. Have **Python 3.9+** installed and the **Claude Code** CLI logged into your
   Claude subscription.
2. Open this folder in **VS Code** and start Claude Code (or run `claude` in a
   terminal opened at this folder).
3. (Optional) Copy `.env.example` to `.env` if you plan to use a skill that
   needs a third-party key. The core works with no `.env` at all.

Full guide: `docs/SETUP.md`.

## Agents

Three subagents with restricted permissions, defined in `.claude/agents/`.
Skills delegate to them through the `agent:` field of their frontmatter.

| Agent | Model | Tools | Usage |
|-------|--------|--------|-------|
| researcher | Sonnet | Read, Glob, Grep, WebSearch | read-only research |
| content-writer | Sonnet | Read, Write, Glob | production in the user's voice |
| code-reviewer | Opus | Read, Grep, Glob | code review, read-only |

## Hooks

Configured in `.claude/settings.json`, executed by the harness, not
bypassable by Claude.

- **PreToolUse** (`.claude/hooks/guardrail_check.py`): blocks dangerous Bash
  commands (`rm -rf`, force-push, `DROP TABLE`, waiting via a self-deadlocking
  `pgrep`). Exit code 2 = blocked.
- **Stop** (`.claude/hooks/memory_capture.py`): asynchronous. Creates the
  day's journal if missing and keeps **one** session activity marker in it. It
  does not read the conversation and consolidates nothing: see
  `.claude/rules/memory-protocol.md`.
- **PostToolUse** (`.claude/hooks/validate_output.py`): checks that a script's
  JSON output is well-formed and does not report a failure.

These hooks are plain Python, with no API key. On Windows, if `python3` is not
on the PATH, it may need to be aliased to `python` (see `docs/SETUP.md`).
