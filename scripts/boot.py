#!/usr/bin/env python
"""Session start in one step.

Every session opened with the same five gestures, always in the same order:
take a snapshot, read memory/MEMORY.md, create and read today's journal, read
the previous one, run `scripts/asks.py session`. A chain that never changes is
walked once here and handed over as one brief (W9, 2026-09-28).

Claude Code runs it through its SessionStart hook: what it prints becomes the
agent's context, so the session starts with zero reads. Any other agent runs
`python scripts/boot.py` once. A missing piece is said in the brief, never
fatal: a session start must not break a session.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import asks, journal, paths, snapshots  # noqa: E402

# A journal is read for its latest events; a long day keeps its tail.
LOG_CHARS = 6000


def _section(title, body):
    return "## {}\n\n{}\n".format(title, body.strip() or "(empty)")


def _read(path, tail=None):
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return "(missing: {})".format(path.relative_to(paths.ROOT).as_posix())
    if tail and len(text) > tail:
        return "[...]\n" + text[-tail:]
    return text


def brief():
    parts = ["# acaOS session start (scripts/boot.py)\n"]
    try:
        snap = snapshots.take("session start", "session")
        parts.append("Undo point `{}` taken: `python scripts/snapshots.py undo --last` "
                     "rewinds this session.\n".format(snap["id"]))
    except Exception as exc:  # the session goes on, the user is told
        parts.append("**No undo point**: the snapshot failed ({}).\n".format(exc))
    # Q-J04c-1 (J04d): a goals plan that closes every loop is said here, once,
    # like a missing undo point; asks.session below stays silent about it.
    # P1-77 (J04e): loops is imported here, so a failed import (no yaml, a
    # broken module) costs the alert only, never the session.
    try:
        from acaos import loops
        alert = loops.plan_alert()
    except Exception:  # a session start must not break a session
        alert = None
    if alert:
        parts.append(alert + "\n")
    today = journal.ensure_journal()
    earlier = sorted(p for p in paths.LOGS.glob("????-??-??.md") if p.name < today.name)
    parts.append(_section("memory/MEMORY.md", _read(paths.MEMORY_INDEX)))
    parts.append(_section("Today's journal ({})".format(today.name), _read(today, LOG_CHARS)))
    if earlier:
        parts.append(_section("Previous journal ({})".format(earlier[-1].name),
                              _read(earlier[-1], LOG_CHARS)))
    try:
        ask = json.dumps(asks.session(), ensure_ascii=False, indent=1)
    except Exception as exc:
        ask = '{{"error": "{}"}}'.format(exc)
    parts.append(_section("What the OS may ask today (scripts/asks.py session)",
                          "```json\n" + ask + "\n```"))
    return "\n".join(parts)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    print(brief())
    return 0


if __name__ == "__main__":
    sys.exit(main())
