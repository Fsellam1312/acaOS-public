#!/usr/bin/env python
"""The screen of each space: what its Overview shows, and its widgets.

The spec and the widgets are data (lib/acaos/screen.py): hello-baby writes
the first spec, the goal loops routine rewrites it when the feedback asks,
and a widget is written in a session with the user. None of them touches the
cockpit's code. Every command prints JSON.

Usage:
  python scripts/screen.py show <space>               the spec as written, and the widgets
  python scripts/screen.py write <space> --file screen.yaml --reason R
  python scripts/screen.py cockpit                    every space, as the cockpit reads it
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import outcome, screen  # noqa: E402


def out(doc, code=0):
    print(json.dumps(doc, ensure_ascii=False, indent=2))
    return code


def main():
    # UTF-8 whatever the console: the cockpit reads this output as UTF-8.
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("show").add_argument("space")
    p = sub.add_parser("write")
    p.add_argument("space")
    p.add_argument("--file", required=True, help="YAML or JSON: panels, hide")
    p.add_argument("--reason", required=True)
    sub.add_parser("cockpit")
    args = parser.parse_args()

    try:
        if args.cmd == "show":
            return out({"status": outcome.SUCCESS, "spec": screen.read(args.space),
                        "widgets": [w["name"] for w in screen.widgets(args.space)]})
        if args.cmd == "write":
            import yaml
            doc = yaml.safe_load(Path(args.file).read_text(encoding="utf-8")) or {}
            return out({"status": outcome.SUCCESS,
                        "spec": screen.write(args.space, doc, args.reason)})
        if args.cmd == "cockpit":
            return out(dict(screen.cockpit(), status=outcome.SUCCESS))
    except (screen.ScreenError, ValueError, TypeError) as err:
        return out({"status": "error", "message": str(err)}, 1)
    return 1


if __name__ == "__main__":
    sys.exit(main())
