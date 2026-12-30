"""Daily journal: creation and appending of one line.

Today's journal (memory/logs/YYYY-MM-DD.md) is the narrative of the day. It
carries no rule: a decision only takes effect once written in the file that
owns it (see docs/SOURCES-OF-TRUTH.md).

Until 2026-09-20, only the Stop hook knew how to write in this journal: on
days without a Claude session, nothing said the daily routine had run. This
module gives scripts the same gesture, without recopying the header template
every time.
"""

from datetime import datetime

from . import paths

LOGS = paths.LOGS

HEADER = (
    "# Journal of {date}\n\n"
    "> This journal is a narrative, not a rule book. A decision\n"
    "> only takes effect when written in its owning\n"
    "> file: see docs/SOURCES-OF-TRUTH.md.\n\n"
    "---\n\n## Events and notes\n\n"
)


def day_path(day=None):
    day = day or datetime.now()
    return LOGS / "{}.md".format(day.strftime("%Y-%m-%d"))


def ensure_journal(day=None):
    """Create today's journal when missing, and return its path."""
    path = day_path(day)
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(
            HEADER.format(date=(day or datetime.now()).strftime("%Y-%m-%d")),
            encoding="utf-8")
    return path


def add_line(text, day=None):
    """Append an event line to today's journal, without an exact duplicate.

    Never brings the caller down: a journal is a trace, not a lock.
    """
    try:
        path = ensure_journal(day)
        line = "- {}\n".format(text.strip())
        content = path.read_text(encoding="utf-8")
        if line in content:
            return {"written": False, "reason": "already present", "file": str(path)}
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(line)
        return {"written": True, "file": str(path)}
    except Exception as exc:
        return {"written": False, "error": str(exc)}
