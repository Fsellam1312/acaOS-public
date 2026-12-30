#!/usr/bin/env python
"""The goal loops: list them, prepare a case, record feedback, learn.

One loop per leaf of the goal tree of config/objectives.yaml (an objective
without sub-goals, or each sub-goal) that carries a `family`: one of the four
verbs hunt, train, build, grow. The mechanics live in lib/acaos/loops.py; the
routine that prepares cases is config/prompts/loop-batch.md, launched by
`python scripts/routines_claude.py run loops`. Every command prints JSON.

Usage:
  python scripts/loops.py list                        every loop and its state
  python scripts/loops.py due                         the loops to prepare now
  python scripts/loops.py cockpit                     every loop with its latest cases and forms (desktop)
  python scripts/loops.py spec <objective>            what the loop prepares and asks
  python scripts/loops.py write-spec <objective> --file spec.json --reason R
  python scripts/loops.py new <objective> --title T --body-file F   (or body on stdin)
         [--kind session|menu|lead|milestone|action|document --data-file data.json]
  python scripts/loops.py update <case> --data-file patch.json      a lead's stage, a milestone's status...
  python scripts/loops.py feedback <case> --set done=yes --set mood=4
  python scripts/loops.py feedback <case> --stdin      answers as a JSON object on stdin
  python scripts/loops.py pending <objective>         feedback not yet learned from
  python scripts/loops.py observe <objective> <case> --theme T --sense correction|positive [--explicit] [--note N]
  python scripts/loops.py processed <objective> <case>
  python scripts/loops.py promote <objective> --theme T --rule "the rule"
  python scripts/loops.py rules <objective>
  python scripts/loops.py stats <objective>
  python scripts/loops.py migrate-families [--dry-run]   practice -> train, run -> grow
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import loops, outcome, paths  # noqa: E402


def out(doc, code=0):
    print(json.dumps(doc, ensure_ascii=False, indent=2))
    return code


def _case_command(args):
    """new, update, feedback: the commands that write one case."""
    if args.cmd in ("new", "update") and getattr(args, "data_file", None):
        import yaml
        data = yaml.safe_load(Path(args.data_file).read_text(encoding="utf-8"))
    else:
        data = None
    if args.cmd == "update":
        state = loops.update_case(args.case, data)
        return out({"status": outcome.SUCCESS, "case": state["id"], "data": state["data"]})
    if args.cmd == "new":
        body = (Path(args.body_file).read_text(encoding="utf-8")
                if args.body_file else sys.stdin.read())
        folder, state = loops.new_case(args.objective, args.title, body,
                                       kind=args.kind, data=data)
        return out({"status": outcome.SUCCESS, "case": state["id"],
                    "folder": paths.rel(folder)})
    if args.cmd == "feedback" and args.stdin:
        # A text for a process goes by stdin, never by argv (J04, 1.6): the
        # answers are one JSON object of texts, read as UTF-8 whatever the
        # console, then written by the same rule as --set.
        if args.set:
            raise loops.LoopError("--stdin or --set, not both")
        try:
            answers = json.loads(sys.stdin.buffer.read().decode("utf-8"))
        except ValueError as err:
            raise loops.LoopError("stdin holds a JSON object of answers: " + str(err))
        if (not isinstance(answers, dict) or not answers
                or not all(isinstance(v, str) for v in answers.values())):
            raise loops.LoopError("stdin holds a JSON object of answers, each a text")
        return out({"status": outcome.SUCCESS,
                    "answers": loops.write_answers(args.case, answers)})
    if args.cmd == "feedback":
        answers = {}
        for item in args.set:
            key, sep, value = item.partition("=")
            if not sep:
                raise loops.LoopError("expected KEY=VALUE: " + item)
            answers[key.strip()] = value.strip()
        return out({"status": outcome.SUCCESS,
                    "answers": loops.write_answers(args.case, answers)})


def main():
    # UTF-8 whatever the console: the cockpit reads this output as UTF-8, and
    # a Windows console code page would garble or refuse an accented answer.
    sys.stdout.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("list")
    sub.add_parser("due")
    sub.add_parser("cockpit")
    sub.add_parser("migrate-families").add_argument("--dry-run", action="store_true")
    p = sub.add_parser("new")
    p.add_argument("objective")
    p.add_argument("--title", required=True)
    p.add_argument("--body-file")
    p.add_argument("--kind")
    p.add_argument("--data-file", help="JSON or YAML: the structured deliverable "
                   "(lib/acaos/templates.py)")
    p = sub.add_parser("update")
    p.add_argument("case")
    p.add_argument("--data-file", required=True)
    p = sub.add_parser("feedback")
    p.add_argument("case")
    p.add_argument("--set", action="append", default=[], metavar="KEY=VALUE")
    p.add_argument("--stdin", action="store_true", help="the answers as a JSON object on stdin")
    p = sub.add_parser("write-spec")
    p.add_argument("objective")
    p.add_argument("--file", required=True, help="JSON or YAML: deliverables, "
                   "cadence_days, batch, feedback [{key, ask}], notes, view {layout, chart}")
    p.add_argument("--reason", required=True)
    for name in ("spec", "pending", "rules", "stats"):
        sub.add_parser(name).add_argument("objective")
    p = sub.add_parser("observe")
    p.add_argument("objective")
    p.add_argument("case")
    p.add_argument("--theme", required=True)
    p.add_argument("--sense", required=True, choices=loops.SENSES)
    p.add_argument("--explicit", action="store_true")
    p.add_argument("--note", default="")
    p = sub.add_parser("processed")
    p.add_argument("objective")
    p.add_argument("case")
    p = sub.add_parser("promote")
    p.add_argument("objective")
    p.add_argument("--theme", required=True)
    p.add_argument("--rule", required=True)
    args = parser.parse_args()

    try:
        if args.cmd == "list":
            return out({"status": outcome.SUCCESS, "difficulty": loops.difficulty(),
                        "loops": [loops.status(o) for o in loops.objectives()]})
        if args.cmd == "due":
            due = loops.due()
            return out({"status": outcome.SUCCESS if due else outcome.NOT_APPLICABLE,
                        "loops": due})
        if args.cmd == "migrate-families":
            changed = loops.migrate_families(args.dry_run)
            return out({"status": outcome.SUCCESS if changed else outcome.NOT_APPLICABLE,
                        "dry_run": args.dry_run, "changed": changed})
        if args.cmd == "cockpit":
            return out(dict(loops.cockpit(), status=outcome.SUCCESS))
        if args.cmd == "spec":
            return out(dict(loops.spec(loops.objective(args.objective)),
                            status=outcome.SUCCESS))
        if args.cmd == "write-spec":
            import yaml
            new = yaml.safe_load(Path(args.file).read_text(encoding="utf-8")) or {}
            return out(dict(loops.write_spec(args.objective, new, args.reason),
                            status=outcome.SUCCESS))
        if args.cmd in ("new", "update", "feedback"):
            return _case_command(args)
        if args.cmd == "pending":
            return out({"status": outcome.SUCCESS,
                        "pending": loops.pending(loops.objective(args.objective))})
        if args.cmd == "observe":
            return out(dict(loops.observe(args.objective, args.case, args.theme, args.sense,
                                          args.explicit, args.note), status=outcome.SUCCESS))
        if args.cmd == "processed":
            loops.mark_processed(args.objective, args.case)
            return out({"status": outcome.SUCCESS})
        if args.cmd == "promote":
            return out({"status": outcome.SUCCESS,
                        "rules": loops.promote(args.objective, args.theme, args.rule)})
        if args.cmd == "rules":
            return out({"status": outcome.SUCCESS,
                        "rules": loops.learning(loops.objective(args.objective))["rules"]})
        if args.cmd == "stats":
            return out(dict(loops.stats(args.objective), status=outcome.SUCCESS))
    except loops.LoopError as err:
        return out({"status": "error", "message": str(err)}, 1)
    return 1


if __name__ == "__main__":
    sys.exit(main())
