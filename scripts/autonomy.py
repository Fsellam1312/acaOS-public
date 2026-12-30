#!/usr/bin/env python
"""How far each goal's routine goes on its own (lib/acaos/autonomy.py).

  show [<goal>]                         every goal's autonomy, or one
  set <goal> [--level N] [--target N]   change it; a jump of more than one
        [--allow ACTION ...]            step is refused until --accept-risk,
        [--sensitive yes|no]            after the risks were said to the user;
        [--accept-risk]                 a sensitive goal stays at 1

Every command prints JSON. A jump without --accept-risk exits 2 with the
risks to say.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import autonomy, goals, outcome  # noqa: E402


def out(doc, code=0):
    print(json.dumps(doc, ensure_ascii=False, indent=2))
    return code


def show(oid=None):
    _, doc = goals.load()
    rows = [dict(autonomy.of(g), objective=g.get("id"), title=g.get("title"))
            for g in doc.get("objectives") or [] if isinstance(g, dict)]
    if oid:
        rows = [r for r in rows if r["objective"] == oid]
        if not rows:
            return out({"status": "error", "message": "no goal {}".format(oid)}, 1)
    return out({"status": outcome.SUCCESS, "default": autonomy.default_level(),
                "levels": {n: dict(v) for n, v in autonomy.LEVELS.items()}, "goals": rows})


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("show").add_argument("goal", nargs="?")
    p = sub.add_parser("set")
    p.add_argument("goal")
    p.add_argument("--level", type=int)
    p.add_argument("--target", type=int)
    p.add_argument("--allow", action="append", help="an action level 4 may do alone")
    p.add_argument("--sensitive", choices=("yes", "no"))
    p.add_argument("--accept-risk", action="store_true")
    args = parser.parse_args()
    if args.cmd == "show":
        return show(args.goal)
    try:
        report = autonomy.change(
            args.goal, level=args.level, target=args.target, allowed=args.allow,
            sensitive=None if args.sensitive is None else args.sensitive == "yes",
            accept_risk=args.accept_risk)
    except autonomy.NeedsConfirmation as exc:
        return out({"status": "needs_confirmation", "message": str(exc),
                    "risks": exc.risks}, 2)
    except autonomy.AutonomyError as exc:
        return out({"status": "error", "message": str(exc)}, 1)
    return out(dict(report, status=outcome.SUCCESS))


if __name__ == "__main__":
    sys.exit(main())
