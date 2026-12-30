#!/usr/bin/env python
"""Single entry point of the views: indicators and next actions.

The command line, the dashboard and the tests all read this script. As long
as every interface recomputed its own counters, two screens could display two
different numbers for the same thing.

Read only: this script writes nothing.

Usage:
  python monitoring.py metrics [--identity <space>]
  python monitoring.py actions [--identity <space>] [--today 2026-09-20]
  python monitoring.py weekly-review [--end 2026-09-14]   # review of the week
  python monitoring.py statistics [--weeks 12]            # cockpit synthesis
  python monitoring.py snapshot          # everything, for the dashboard
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "lib"))
from acaos import actions as actions_lib  # noqa: E402
from acaos import metrics as metrics_lib  # noqa: E402
from acaos import model, paths, store  # noqa: E402


def tracking_state():
    """Per registry: stocks per status, cumulatives per declared event,
    outcomes of the closed entries. A registry not created yet is None."""
    state = {}
    for registry, file in paths.TRACKING_REGISTRIES.items():
        if not file.exists():
            state[registry] = None
            continue
        entries = store.load(file).get("entries", [])
        stocks, outcomes = {}, {}
        for entry in entries:
            stocks[entry.get("status")] = stocks.get(entry.get("status"), 0) + 1
            if entry.get("status") == "closed":
                key = entry.get("outcome") or "unknown"
                outcomes[key] = outcomes.get(key, 0) + 1
        state[registry] = {
            "total": len(entries), "stocks": stocks,
            "cumulatives": {e: sum(1 for x in entries if model.has_event(x, e))
                            for e in model.TRACKING_EVENTS},
            "outcomes": outcomes}
    return state


def cmd_metrics(args):
    result = metrics_lib.compute(args.identity)
    result["status"] = "success"
    result["tracking"] = tracking_state()
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


def cmd_actions(args):
    summary = actions_lib.summary(args.identity, args.today)
    summary["status"] = "success"
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0


def cmd_weekly_review(args):
    result = metrics_lib.weekly_review(args.end)
    result["status"] = "success"
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


def cmd_statistics(args):
    result = metrics_lib.general_statistics(args.weeks)
    result["status"] = "success"
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


def cmd_snapshot(args):
    """Everything a view needs, computed once."""
    result = {
        "status": "success",
        "generated": model.today(),
        "objectives": metrics_lib.compute(),
        "tracking": tracking_state(),
        "actions": {identity: actions_lib.summary(identity, args.today)
                    for identity in model.IDENTITIES},
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("metrics")
    p.add_argument("--identity", choices=list(model.IDENTITIES))
    p = sub.add_parser("actions")
    p.add_argument("--identity", choices=list(model.IDENTITIES))
    p.add_argument("--today")
    p = sub.add_parser("weekly-review")
    p.add_argument("--end", help="last day of the week to review, YYYY-MM-DD "
                                 "(default: current week)")
    p = sub.add_parser("statistics")
    p.add_argument("--weeks", type=int, default=12)
    p = sub.add_parser("snapshot")
    p.add_argument("--today")
    args = parser.parse_args()
    return {"metrics": cmd_metrics, "actions": cmd_actions,
            "weekly-review": cmd_weekly_review,
            "statistics": cmd_statistics,
            "snapshot": cmd_snapshot}[args.cmd](args)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
