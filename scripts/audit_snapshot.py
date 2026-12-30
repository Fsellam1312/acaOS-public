#!/usr/bin/env python
"""Compact, deterministic snapshot for the independent audit of the acaOS.

The model does not recompute the metrics and does not choose which runs to
count. This script gathers the canonical proofs without modifying anything:
health, freshness, successes per critical routine and outcome KPIs.
"""

import json
import subprocess
import sys
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "lib"))
sys.path.insert(0, str(ROOT / "scripts"))

import automations  # noqa: E402
from acaos import metrics, outcome, paths, store  # noqa: E402


def _healthcheck():
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts" / "healthcheck.py"),
         "--format", "json", "--no-log"],
        cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8",
        timeout=120,
    )
    try:
        return json.loads(result.stdout)
    except (TypeError, ValueError):
        return {"status": "error", "message": "unreadable healthcheck output",
                "code": result.returncode}


def _success_per_routine(since_days=7):
    limit = datetime.now() - timedelta(days=since_days)
    doc = store.load(paths.RUNS, {"runs": {}})
    auto_states = automations.states()["automations"]
    critical = [a["name"] for a in auto_states
                if a["routine"] == "scheduled" and not a["name"].startswith("hook/")]
    outputs = []
    for name in critical:
        history = []
        for entry in doc.get("runs", {}).get(name, []):
            try:
                date = datetime.strptime(entry["timestamp"], "%Y-%m-%dT%H:%M:%S")
            except (KeyError, ValueError):
                continue
            if date >= limit:
                history.append(entry)
        successes = sum(outcome.normalize(e.get("status")) == outcome.SUCCESS
                        for e in history)
        outputs.append({
            "name": name,
            "runs": len(history),
            "successes": successes,
            "success_rate": round(successes / len(history), 3) if history else None,
        })
    return outputs


def _results():
    objectives = metrics.compute()
    values = {}
    for objective in objectives.get("objectives", []):
        for kpi in objective.get("kpis", []):
            values[kpi["key"]] = {
                "value": kpi.get("value"),
                "target": kpi.get("target"),
                "measured": kpi.get("measured"),
            }
    return {"kpis": values, "weekly_review": metrics.weekly_review()}


def build():
    auto_states = automations.states()["automations"]
    active = [{"name": a["name"], "state": a["run_state"],
               "freshness": a["freshness"], "last_success": a["last_success"]}
              for a in auto_states if a["active"]]
    return {
        "status": "success",
        "generated_on": datetime.now().isoformat(timespec="seconds"),
        "read_only": True,
        "health": _healthcheck(),
        "active_automations": active,
        "reliability_7_days_per_routine": _success_per_routine(),
        "results": _results(),
    }


def main():
    print(json.dumps(build(), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
