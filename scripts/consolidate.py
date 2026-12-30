#!/usr/bin/env python
"""Check that the decisions taken actually landed in a reference file.

The Stop hook consolidates nothing: it places an activity marker, that is
all. Consolidation is an explicit act, and this script makes it verifiable.

It does two things, and nothing else:

  1. it lifts from the journals the sentences that announce a decision;
  2. it says, for each one, whether `memory/decisions.md` references it, and
     towards which reference file it points.

**It never writes into a reference file on your behalf.** A decision copied
automatically from a journal would be exactly the failure being removed: a
sixth copy of a rule, without arbitration.

Usage:
  python scripts/consolidate.py
  python scripts/consolidate.py --since 2026-09-10
"""

import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import paths  # noqa: E402

# What, inside a journal, announces a decision rather than a report. The
# signals are neutral: they match the wording of a decision, never a person's
# name.
SIGNALS = re.compile(
    r"(decision made|settled by the user|user settled|user decided|upon the user's decision"
    r"|standing instruction|arbitration confirmed"
    r"|decision of \d{4}-\d{2}-\d{2}|new rule|rule changed"
    r"|d[ée]cision (?:prise|valid[ée]e)|tranch[ée] par l'utilisateur"
    r"|l'utilisateur a tranch[ée]|consigne|arbitrage valid[ée]"
    r"|r[èe]gle nouvelle|r[èe]gle chang[ée])", re.I)


def decision_lines(since=None):
    found = []
    if not paths.LOGS.exists():
        return found
    for journal in sorted(paths.LOGS.glob("*.md")):
        day = journal.stem
        if since and day < since:
            continue
        for number, line in enumerate(journal.read_text(encoding="utf-8",
                                                         errors="replace").splitlines(), 1):
            text = line.strip(" -*>\t")
            if len(text) < 20 or not SIGNALS.search(text):
                continue
            found.append({"day": day,
                          "where": "{}:{}".format(paths.rel(journal), number),
                          "text": text[:280]})
    return found


def decisions_index():
    """The registry of consolidated decisions, when it exists."""
    if not paths.DECISIONS.exists():
        return ""
    return paths.DECISIONS.read_text(encoding="utf-8", errors="replace")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--since", default=None, help="only look from this date on")
    args = parser.parse_args()

    registry = decisions_index()
    candidates = decision_lines(args.since)
    to_consolidate = []
    for candidate in candidates:
        # A decision counts as consolidated when the registry cites the day
        # and a few words of the line. Crude, but enough to miss nothing
        # without pretending to understand the text.
        words = [m for m in re.findall(r"[A-Za-z\u00C0-\u017F]{5,}", candidate["text"])[:6]]
        seen = candidate["day"] in registry and any(m.lower() in registry.lower() for m in words)
        if not seen:
            to_consolidate.append(candidate)

    print(json.dumps({
        "status": "success",
        "registry": paths.rel(paths.DECISIONS),
        "registry_exists": paths.DECISIONS.exists(),
        "decisions_spotted": len(candidates),
        "not_consolidated": len(to_consolidate),
        "to_process": to_consolidate[:30],
        "reminder": "Consolidating means: write the rule into its reference "
                    "file (docs/SOURCES-OF-TRUTH.md says which one), replace "
                    "the copies with a pointer, then add a line in "
                    + paths.rel(paths.DECISIONS),
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
