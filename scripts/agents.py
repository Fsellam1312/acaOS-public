#!/usr/bin/env python
"""The coding agents acaOS runs on (lib/acaos/agents.py).

  list                 every known agent and what it can do
  detect               the agents installed on this machine
  chat                 what the cockpit's chat can start, and the agent selected
  render [--check]     regenerate docs/COMPATIBILITY.md and data/generated/SKILLS-INDEX.md,
                       or only report the stale ones

Every command prints JSON.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import agents, outcome  # noqa: E402


def out(doc, code=0):
    print(json.dumps(doc, ensure_ascii=False, indent=2))
    return code


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    sub.add_parser("detect")
    sub.add_parser("chat")
    sub.add_parser("render").add_argument("--check", action="store_true")
    args = parser.parse_args()

    if args.cmd == "list":
        return out({"status": outcome.SUCCESS, "agents": agents.AGENTS})
    if args.cmd == "chat":
        return out(dict(agents.chat(), status=outcome.SUCCESS))
    if args.cmd == "detect":
        found = agents.detect()
        return out({"status": outcome.SUCCESS if found else outcome.NOT_APPLICABLE,
                    "installed": found})
    stale = agents.render(check=args.check)
    if args.check:
        return out({"status": outcome.FAILURE if stale else outcome.SUCCESS, "stale": stale},
                   1 if stale else 0)
    return out({"status": outcome.SUCCESS, "rendered": stale})


if __name__ == "__main__":
    sys.exit(main())
