#!/usr/bin/env python3
"""
Hook: session activity marker (Stop hook)

What this hook does, exactly:
  1. it creates today's journal (memory/logs/YYYY-MM-DD.md) if missing;
  2. it places **one** session activity marker in it, with the time the
     session started, and never rewrites it.

What it does not do, and never did: read the conversation, extract facts from
it, consolidate a decision, update MEMORY.md or a reference file. The
documentation long announced an automatic fact extraction; that was false, and
it let people believe decisions were being recorded on their own. They are
not.

**Consolidation is an explicit act.** See `.claude/rules/memory-protocol.md`,
section "Consolidating decisions", and `python scripts/consolidate.py`, which
checks that a decision read in a journal was indeed written in the file that
owns it.

A hook must never break a session: every error is swallowed.
"""

import json
import re
import sys
from datetime import datetime
from pathlib import Path

PROJECT_ROOT = Path(__file__).parent.parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

MARKER = "<!-- session-marker:"


def journal():
    """The module that owns the daily journal.

    Imported at call time rather than at load time: if lib/acaos is missing
    (partial copy, restore in progress), the hook stays silent instead of
    crashing.
    """
    from lib.acaos import journal as module
    return module


def get_today_log_path():
    return journal().day_path()


def ensure_today_log():
    """Create today's journal if missing, and return it.

    The header template lived here in duplicate since lib/acaos/journal.py
    carries it (2026-09-20). Two copies of the same format always drift: this
    hook now asks the module for the gesture, it no longer recopies it.
    """
    return journal().ensure_journal()


def mark_session(session_id):
    """Place this session's marker once, at its first answer.

    One marker per session, not one per answer: fifty identical lines in a
    journal say nothing more than the first one, and drown what the session
    actually wrote. The marker is never rewritten either (2026-09-27): a time
    refreshed at every answer left the journal modified after each one, so a
    versioned install always had an uncommitted change to push.
    """
    log_path = ensure_today_log()
    content = log_path.read_text(encoding="utf-8")
    pattern = re.compile(r"^- \[\d{2}:\d{2}\] active session "
                         + re.escape(MARKER + session_id) + r" -->$", re.M)
    if pattern.search(content):
        return
    time = datetime.now().strftime("%H:%M")
    with open(log_path, "a", encoding="utf-8") as handle:
        handle.write("- [{}] active session {}{} -->\n".format(time, MARKER, session_id))


def main():
    try:
        ensure_today_log()
        payload = sys.stdin.read() if not sys.stdin.isatty() else ""
        if not payload:
            return
        try:
            data = json.loads(payload)
        except json.JSONDecodeError:
            return
        session_id = str(data.get("session_id") or "unknown")[:64]
        mark_session(session_id)
    except Exception:
        # A hook never takes a session down.
        pass


if __name__ == "__main__":
    main()
