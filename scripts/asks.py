#!/usr/bin/env python
"""When the OS may ask the user something (lib/acaos/asks.py).

  session                                 at session start: the routine offer
                                          and the periodic feedback, due or not
  feedback-due <moment>                   onboarding, tour, delivery,
                                          long-session, periodic
  feedback <moment> --answer TEXT | --answer-stdin | --skipped
  routine yes|no|reopen                   the user's answer to the routine offer

Every command prints JSON: {"ask": true|false, "why": ...} for the checks.
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import asks, outcome  # noqa: E402


def out(doc, code=0):
    print(json.dumps(doc, ensure_ascii=False, indent=2))
    return code


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("session")
    sub.add_parser("feedback-due").add_argument("moment", choices=asks.MOMENTS)
    p = sub.add_parser("feedback")
    p.add_argument("moment", choices=asks.MOMENTS)
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--answer")
    group.add_argument("--answer-stdin", action="store_true",
                       help="the answer on stdin, read as UTF-8 (a text never goes by argv)")
    group.add_argument("--skipped", action="store_true")
    sub.add_parser("routine").add_argument("answer", choices=("yes", "no", "reopen"))
    args = parser.parse_args()
    try:
        if args.cmd == "session":
            return out(dict(asks.session(), status=outcome.SUCCESS))
        if args.cmd == "feedback-due":
            return out(dict(asks.feedback_due(args.moment), status=outcome.SUCCESS))
        if args.cmd == "feedback":
            answer = args.answer
            if args.answer_stdin:
                try:
                    answer = sys.stdin.buffer.read().decode("utf-8")
                except UnicodeDecodeError as err:
                    raise asks.AskError("the answer on stdin is UTF-8: " + str(err))
            return out(dict(asks.feedback_record(args.moment, answer, args.skipped),
                            status=outcome.SUCCESS))
        return out(dict(asks.routine_answer(args.answer), status=outcome.SUCCESS))
    except asks.AskError as exc:
        return out({"status": "error", "message": str(exc)}, 1)


if __name__ == "__main__":
    sys.exit(main())
