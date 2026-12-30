#!/usr/bin/env python
"""Regenerate the readable views from the canonical data.

Some duplications are useful: an Obsidian note reads in the vault, a JSON
does not. But a hand-written note describing a state becomes wrong at the
very next session, without anyone seeing it. Here, those notes are
**generated**, they carry their origin banner, and `scripts/healthcheck.py`
reports every gap between the source and the generated file.

Views produced: those declared in VIEWS below, each path with its renderer.
The core declares none today.

Usage:
  python scripts/render_views.py            # writes
  python scripts/render_views.py --check    # writes nothing, reports the gaps
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import paths, runs, store  # noqa: E402

GENERATOR = "scripts/render_views.py"


def _without_banner(text):
    """Compare the substance, not the generation timestamp."""
    if text.startswith("<!-- GENERATED"):
        end = text.find("-->")
        if end != -1:
            return text[end + 3:].lstrip("\n")
    return text


def _table(headers, rows):
    if not rows:
        return "_No row._\n"
    out = ["| " + " | ".join(headers) + " |",
           "|" + "|".join(["---"] * len(headers)) + "|"]
    for row in rows:
        out.append("| " + " | ".join(str(c if c not in (None, "") else "-") for c in row) + " |")
    return "\n".join(out) + "\n"


# Generated file -> function returning its text. Empty: no view in the core.
VIEWS = {}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true",
                        help="write nothing, report the files that drifted")
    args = parser.parse_args()

    results = []
    gaps = 0
    for path, render in VIEWS.items():
        expected = render()
        current = path.read_text(encoding="utf-8") if path.exists() else None
        identical = current is not None and _without_banner(current) == _without_banner(expected)
        if not identical and not args.check:
            store.write_atomic(path, expected)
        if not identical:
            gaps += 1
        results.append({"view": paths.rel(path),
                        "state": "up_to_date" if identical else
                                 ("gap_detected" if args.check else "regenerated")})
    if not args.check:
        runs.record("os/render_views", "success",
                    "{} view(s) regenerated".format(gaps),
                    {"regenerated": gaps, "views": len(VIEWS)})

    print(json.dumps({"status": "error" if (args.check and gaps) else "success",
                      "check": args.check, "gaps": gaps, "views": results},
                     ensure_ascii=False, indent=2))
    return 1 if (args.check and gaps) else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
