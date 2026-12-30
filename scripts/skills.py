#!/usr/bin/env python
"""Install or park goal packs: the skills that serve one kind of goal.

The kernel skills are always installed. A pack (a skill folder with a
pack.yaml, see lib/acaos/packs.py) is either installed in .claude/skills/,
where Claude loads it, or parked in .claude/skills-catalog/, where it costs
nothing and triggers nothing. Installing or parking moves the folder, nothing
else: data/<space>/ is never touched, and the move is undone by the opposite
command.

After a change, Claude Code picks up the new skill list at its next session,
and the Windows routines follow with `python scripts/routines_claude.py
install` (a routine whose pack is parked is removed from the scheduler).

Usage:
  python scripts/skills.py list
  python scripts/skills.py install <pack> [<pack>...]   (with what it requires)
  python scripts/skills.py park    <pack> [<pack>...]
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import packs  # noqa: E402


def show(args):
    rows = []
    for name, skill in packs.inventory().items():
        pack = skill["pack"]
        rows.append({
            "skill": name,
            "installed": skill["installed"],
            "kind": pack["kind"] if pack else "kernel",
            "family": (pack or {}).get("family"),
            "serves": (pack or {}).get("serves", []),
            "requires": (pack or {}).get("requires", []),
        })
    print(json.dumps({"status": "success", "skills": rows}, ensure_ascii=False, indent=2))
    return 0


def change(args):
    try:
        moved = (packs.install if args.cmd == "install" else packs.park)(args.packs)
    except packs.PackError as err:
        print(json.dumps({"status": "error", "message": str(err)}, ensure_ascii=False))
        return 1
    print(json.dumps({
        "status": "success",
        "installed" if args.cmd == "install" else "parked": moved,
        "next": "restart the agent session; then "
                "python scripts/routines_claude.py install <the routines the user wants>",
    }, ensure_ascii=False, indent=2))
    return 0


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    for cmd in ("install", "park"):
        p = sub.add_parser(cmd)
        p.add_argument("packs", nargs="+")
    args = parser.parse_args()
    return show(args) if args.cmd == "list" else change(args)


if __name__ == "__main__":
    sys.exit(main())
