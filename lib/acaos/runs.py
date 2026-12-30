"""Execution journal of the automations.

An available capability is not an active routine. `config/automations.yaml`
declares what exists and what is really scheduled; this journal records what
actually ran. Reconciling the two is what makes a last success, an error, or
a simply-unknown state visible.
"""

from datetime import datetime

from . import outcome, paths, store

MAX_PER_AUTOMATION = 30

# Mapping between the contract outcome (lib/acaos/outcome.py) and the word
# displayed by state(). "failure" is the word the existing consumers
# (healthcheck.py, automations.py) compare; changing it would break readings
# without fixing anything.
STATE_LABEL = {
    outcome.SUCCESS: "ok",
    outcome.PARTIAL: "partial",
    outcome.FAILURE: "failure",
    outcome.NOT_APPLICABLE: "not_run",
}


def record(name, status, detail="", result=None, duration_s=None):
    """Log a run. Never blocking for the calling script.

    `status` must be one of the four outcomes of lib/acaos/outcome.py. Old
    values ("echec", "error") stay readable by state() but must no longer be
    written by a fixed script.

    `duration_s` is the wall time of the run, in seconds. Without it, nobody
    can tell whether a routine finishes in its window: the finding of
    2026-09-20 (no entry of data/runs.json carried a duration) comes from
    that: the field existed per step, never at the run level.
    """
    timestamp = datetime.now().strftime("%Y-%m-%dT%H:%M:%S")
    entry = {"timestamp": timestamp, "status": status, "detail": str(detail)[:500]}
    if duration_s is not None:
        entry["duration_s"] = round(float(duration_s), 1)
    if result is not None:
        entry["result"] = result
    try:
        with store.edit(paths.RUNS, {"runs": {}}) as doc:
            history = doc.setdefault("runs", {}).setdefault(name, [])
            history.append(entry)
            del history[:-MAX_PER_AUTOMATION]
    except Exception as exc:  # the journal must never break a workflow
        return {"recorded": False, "error": str(exc)}
    try:
        # What matters to the user surfaces in their notifications. Same rule:
        # never blocking.
        from . import notifications
        notifications.report_run(name, status, detail, result, timestamp)
    except Exception:
        pass
    return {"recorded": True, "timestamp": timestamp}


def state(name, stale_after_hours=None):
    """Last success, last error, last run and freshness.

    `stale_after_hours`, when provided, computes freshness from the last
    success: an old success does not prove a routine works today.
    """
    doc = store.load(paths.RUNS, {"runs": {}})
    history = doc.get("runs", {}).get(name, [])
    if not history:
        return {"name": name, "state": "unknown", "last_success": None,
                "last_error": None, "runs": 0, "freshness": "unknown"}
    successes = [e for e in history if outcome.normalize(e.get("status")) == outcome.SUCCESS]
    errors = [e for e in history if outcome.normalize(e.get("status")) != outcome.SUCCESS]
    last = history[-1]
    last_status = outcome.normalize(last.get("status"))

    freshness = "unknown"
    if stale_after_hours is not None:
        if not successes:
            freshness = "never_succeeded"
        else:
            try:
                success_time = datetime.strptime(
                    successes[-1]["timestamp"], "%Y-%m-%dT%H:%M:%S")
                age_hours = (datetime.now() - success_time).total_seconds() / 3600
                freshness = "stale" if age_hours > stale_after_hours else "fresh"
            except (KeyError, ValueError):
                freshness = "unknown"

    durations = [e["duration_s"] for e in history if isinstance(e.get("duration_s"), (int, float))]

    return {
        "name": name,
        "state": STATE_LABEL.get(last_status, "failure"),
        "last_run": last.get("timestamp"),
        "last_success": successes[-1].get("timestamp") if successes else None,
        "last_result": successes[-1].get("result") if successes else None,
        "last_error": errors[-1] if errors else None,
        "runs": len(history),
        "freshness": freshness,
        "duration_s": last.get("duration_s"),
        "duration_s_max": max(durations) if durations else None,
    }
