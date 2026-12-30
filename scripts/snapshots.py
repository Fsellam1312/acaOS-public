#!/usr/bin/env python
"""Nothing is irreversible: snapshots of the install, and undo
(lib/acaos/snapshots.py).

  take [--label L] [--source S]   record the state before a session or routine
  list [--limit N]                snapshots, newest first
  changes <id> | --last           what changed since a snapshot
  undo <id> | --last              bring the files back to that snapshot (an
                                  undo takes its own snapshot first, so it
                                  can be undone too)

Every command prints JSON.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import outcome, snapshots  # noqa: E402


def out(doc, code=0):
    print(json.dumps(doc, ensure_ascii=False, indent=2))
    return code


def _target(args):
    if args.last:
        doc = snapshots.last()
        if doc is None:
            raise snapshots.SnapshotError("no snapshot yet")
        return doc["id"]
    if not args.id:
        raise snapshots.SnapshotError("give a snapshot id or --last")
    return args.id


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("take")
    p.add_argument("--label", default="session start")
    p.add_argument("--source", default="session")
    sub.add_parser("list").add_argument("--limit", type=int, default=10)
    for name in ("changes", "undo"):
        p = sub.add_parser(name)
        p.add_argument("id", nargs="?")
        p.add_argument("--last", action="store_true")
    args = parser.parse_args()

    try:
        if args.cmd == "take":
            return out(dict(snapshots.take(args.label, args.source), status=outcome.SUCCESS))
        if args.cmd == "list":
            items = snapshots.history(limit=args.limit)
            for item in items[:3]:
                item["changes_since"] = sum(len(v) for v in snapshots.changes(item["id"]).values())
            return out({"status": outcome.SUCCESS, "snapshots": items})
        sid = _target(args)
        if args.cmd == "changes":
            return out(dict(snapshots.changes(sid), id=sid, status=outcome.SUCCESS))
        report = snapshots.undo(sid)
        done = bool(report["restored"] or report["moved_aside"])
        return out(dict(report, status=outcome.SUCCESS if done else outcome.NOT_APPLICABLE))
    except snapshots.SnapshotError as exc:
        return out({"status": "error", "message": str(exc)}, 1)


if __name__ == "__main__":
    sys.exit(main())
