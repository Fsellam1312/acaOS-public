# Memory Protocol (Local Edition)

Two layers, both on the local filesystem. No cloud, no API keys by default.

- **Layer 1, native auto-memory** (`~/.claude/projects/<project>/memory/`):
  loaded automatically every session. Stable project facts: user identity,
  conventions, technical decisions. Write here when something is worth keeping
  across sessions.
- **Layer 2, daily logs + pointer index** (`memory/logs/YYYY-MM-DD.md` and
  `memory/MEMORY.md`): the chronological narrative, plus an index of
  **pointers** saying which file is authoritative for which subject. Not a
  store of rules. See `docs/SOURCES-OF-TRUTH.md`.

**At session start:** Layer 1 loads by itself; `python scripts/boot.py` hands
over `memory/MEMORY.md`, today's log (created if missing) and the previous one
(Claude Code runs it through its SessionStart hook).

**During the session:** append notable events to today's log; write durable
facts to Layer 1, and a short line in `memory/MEMORY.md` only if it must always
be in view. Never store secrets in any memory file: they live in `.env`.

**The Stop hook** (`.claude/hooks/memory_capture.py`) only creates today's log
and refreshes one session marker in it. It reads nothing, extracts nothing,
consolidates nothing.

## Consolidating decisions

A business decision **only exists for the OS once it is written in the file
that is authoritative over its domain**. A journal narrates; it does not
decide. An instruction stacked on top of a contradicted rule creates one more
copy, it fixes nothing.

1. **Identify the owner file** in `docs/SOURCES-OF-TRUTH.md`.
2. **Replace the existing rule there.** Replace, do not stack.
3. **Delete the copies** elsewhere, or turn them into pointers. A copy a tool
   needs is generated (`scripts/render_views.py`).
4. **Add a line in `memory/decisions.md`**: the decision, its date, the file
   where it landed.

Then `python scripts/consolidate.py` (unconsolidated decisions) and
`python scripts/healthcheck.py` (a removed rule that came back, a copy that
drifted). When a rule replaces one likely to reappear, add its pattern to
`RETIRED_RULES` in `scripts/healthcheck.py`.

## What goes where

| Content | Where |
|---------|-------|
| Stable facts about the user and the system | native memory (layer 1) |
| Chronological narrative of the day | `memory/logs/YYYY-MM-DD.md` |
| Pointers to the authoritative file | `memory/MEMORY.md` |
| Business rules and objectives | their owner file, never memory |
| Index of decisions and where they landed | `memory/decisions.md` |
| API keys, secrets | `.env` only |
| Code structure, paths | read directly from the repository |

**Optional layer 3** (mem0 + Pinecone, semantic search): disabled by default,
not needed. Skill `memory` and `docs/MEMORY-UPGRADE.md`.
