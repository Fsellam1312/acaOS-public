#!/usr/bin/env python
"""Real state of the automations: what exists, what runs, what failed.

Reconciles two things that used to be confused:

  config/automations.yaml   what the OS can do and what is scheduled
  data/runs.json            what actually ran, and with which result

A capability without a routine is not an automatic watch: it is launched by
hand, and that reads here in full letters. An "unknown" state stays unknown;
it does not become "ok" for lack of information.

Usage:
  python scripts/automations.py
  python scripts/automations.py --format table
"""

import argparse
import datetime
import io
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import paths, runs  # noqa: E402
import yaml  # noqa: E402  (after acaos: it switches to the recorded Python first)


def json_date(value):
    """A bare YAML date (checked_on: 2026-10-20) is a date object: written as ISO text.

    Anything else that JSON cannot write still raises TypeError, as before.
    """
    if isinstance(value, (datetime.date, datetime.datetime)):
        return value.isoformat()
    raise TypeError("not JSON serializable: {}".format(type(value).__name__))


def env_keys_present():
    """Names of keys holding a non-empty value in .env.

    Never the values themselves: only the presence counts here. Presence of a
    key and working remote access are two different states; what this
    function says is only the first.
    """
    env_path = paths.ROOT / ".env"
    present = set()
    if not env_path.exists():
        return present
    with io.open(env_path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            if value.strip().strip('"').strip("'"):
                present.add(key.strip())
    return present


def last_session_marker():
    """Latest session-activity marker of the journal, ISO or None.

    Declared proof of the Stop hook in config/automations.yaml: memory_capture
    never writes into runs.json (instrumented: false), it places a marker in
    today's journal at the end of every answer. Without this read, the table
    displayed "never" for a hook that runs at every session.
    """
    journals = sorted((paths.ROOT / "memory" / "logs").glob("*.md"), reverse=True)
    for path in journals[:30]:
        last = None
        with io.open(path, encoding="utf-8", errors="replace") as handle:
            for line in handle:
                if "session-marker" in line:
                    last = line
        if last:
            timestamp = re.search(r"\[(\d{2}:\d{2})\]", last)
            time = timestamp.group(1) if timestamp else "00:00"
            return "{}T{}:00".format(path.stem, time)
    return None


def states():
    with io.open(paths.AUTOMATIONS, encoding="utf-8") as handle:
        config = yaml.safe_load(handle)
    present = env_keys_present()
    outputs = []
    for entry in config.get("automations", []):
        stale = entry.get("stale_after_hours")
        run = runs.state(entry["name"], stale_after_hours=stale)
        routine = entry.get("routine", "none")
        prerequisites = entry.get("prerequisites") or []
        keys_present = all(p in present for p in prerequisites) if prerequisites else True
        # Working remote access reads from the last real success, not from the
        # mere presence of the keys: a present key may be revoked, expired,
        # or point at an account without the right grants.
        access_verified = run.get("last_success") is not None

        # A non-instrumented hook does not write into runs.json: its state
        # reads from the proof declared in automations.yaml. Without a
        # machine-readable proof, the state stays unknown (it does not become
        # "ok" for lack of information) and the success displays "not
        # instrumented" rather than "never", which would be false.
        success_display = None
        if entry.get("instrumented") is False:
            proof = (entry.get("proof") or "").lower()
            run = dict(run)
            if "session marker" in proof:
                marker = last_session_marker()
                if marker:
                    run["state"] = "ok"
                    run["last_success"] = marker
            elif "proof" in proof:
                success_display = "not instrumented"

        outputs.append({
            "name": entry["name"],
            "capability": (entry.get("capability") or "").strip(),
            "command": entry.get("command"),
            "routine": routine,
            "active": routine != "none",
            "scheduler": entry.get("scheduler"),
            "frequency": entry.get("frequency"),
            "prerequisites": prerequisites,
            "prereq_keys_present": keys_present,
            "prereq_access_verified": access_verified,
            "run_state": run["state"],
            "freshness": run.get("freshness"),
            "last_success": run.get("last_success"),
            "last_success_display": success_display or run.get("last_success"),
            "last_result": run.get("last_result"),
            "last_error": run.get("last_error"),
            "next_run": entry.get("next_run"),
            "note": (entry.get("note") or "").strip() or None,
        })
    return {"checked_on": config.get("checked_on"), "automations": outputs}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--format", choices=["json", "table"], default="json")
    args = parser.parse_args()
    result = states()
    if args.format == "table":
        lines = ["{:<28} {:<22} {:<10} {:<10} {:<20}".format(
            "AUTOMATION", "ROUTINE", "STATE", "FRESHNESS", "LAST SUCCESS")]
        for a in result["automations"]:
            lines.append("{:<28} {:<22} {:<10} {:<10} {:<20}".format(
                a["name"][:28], a["routine"][:22], a["run_state"][:10],
                str(a.get("freshness") or "-")[:10],
                str(a.get("last_success_display") or "never")[:20]))
        inactive = [a["name"] for a in result["automations"] if not a["active"]]
        lines.append("")
        lines.append("Launched by hand, nothing triggers them: "
                     + (", ".join(inactive) if inactive else "none"))
        print("\n".join(lines))
    else:
        result["status"] = "success"
        print(json.dumps(result, ensure_ascii=False, indent=2, default=json_date))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
