#!/usr/bin/env python
"""The comfort profile: how the user likes to be treated (lib/acaos/comfort.py).

  show                                   the profile, defaults filled in
  set <key> <value> --reason R           pace, humor, check_ins_per_week,
                                         gentle_topics (comma separated)
  learn --seen S --means M --do D        a signal the OS noticed
  forget <n> [--reason R]                drop a signal the user says is wrong

Every command prints JSON.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import comfort, outcome  # noqa: E402


def out(doc, code=0):
    print(json.dumps(doc, ensure_ascii=False, indent=2))
    return code


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("show")
    p = sub.add_parser("set")
    p.add_argument("key")
    p.add_argument("value")
    p.add_argument("--reason", required=True)
    p = sub.add_parser("learn")
    for name in ("--seen", "--means", "--do"):
        p.add_argument(name, required=True)
    p = sub.add_parser("forget")
    p.add_argument("index", type=int)
    p.add_argument("--reason", default="corrected by the user")
    args = parser.parse_args()
    try:
        if args.cmd == "show":
            profile = comfort.load()
        elif args.cmd == "set":
            profile = comfort.set_value(args.key, args.value, args.reason)
        elif args.cmd == "learn":
            profile = comfort.learn(args.seen, args.means, args.do)
        else:
            profile = comfort.forget(args.index, args.reason)
    except comfort.ComfortError as exc:
        return out({"status": "error", "message": str(exc)}, 1)
    profile["changes"] = profile["changes"][-5:]
    return out(dict(profile, status=outcome.SUCCESS))


if __name__ == "__main__":
    sys.exit(main())
