"""Computing the indicators, from config/objectives.yaml.

One single computation, used by the command line, by the dashboard and by the
tests. As long as every interface recomputed its own counters, they could
display two different numbers for the same thing.

Three rules hold everything together:

1. **A cumulative counts events, a stock counts statuses.** A confirmation
   stays counted when the entry closes.
2. **An unrecorded value is None, never zero.** Zero is a result; the absence
   of a measurement is not one.
3. **A target marked `to_confirm` is not a commitment.** It is rendered as
   such, never as a valid objective.
"""

import io
from datetime import datetime, timedelta

import yaml

from . import model, paths, store


def load_objectives():
    with io.open(paths.OBJECTIVES, encoding="utf-8") as handle:
        return yaml.safe_load(handle)


def _cases(source):
    """The records of a source, or None when the source does not exist."""
    if source == "tracking":
        # Every declared registry. None only when none of them exists yet.
        files = [f for f in paths.TRACKING_REGISTRIES.values() if f.exists()]
        if not files:
            return None
        return [e for f in files for e in store.load(f).get("entries", [])]
    return None


def _kpi_value(kpi, period):
    """The value of a KPI, or None when it is not measurable."""
    source = kpi.get("source", "manual")
    cases = _cases(source)
    if cases is None:
        return None, "no connected source" if source == "manual" \
            else "missing source: {}".format(source)

    if kpi.get("type") == "stock":
        statuses = set(kpi.get("statuses") or [])
        field = "status"
        return sum(1 for c in cases if c.get(field) in statuses), None

    if kpi.get("type") == "cumulative":
        event = kpi.get("event")
        if not event:
            return None, "no event declared"
        total = 0
        for case in cases:
            dates = [f.get("date") for f in case.get("events", [])
                     if f.get("type") == event]
            if not dates:
                continue
            if kpi.get("period_bounded"):
                # An unknown date falls in no period. It is neither counted
                # nor turned into a zero.
                if not any(model.in_period(d, period.get("start"), period.get("end"))
                           for d in dates):
                    continue
            total += 1
        return total, None

    return None, "unknown KPI type: {}".format(kpi.get("type"))


def _effective_period(objective, global_period):
    """The period used to bound the KPIs of this objective.

    A deadline of its own replaces the global period only when arbitrated
    (status valid). A narrative deadline not yet decided (to_decide) stays
    displayed, but does not change the computation: the fallback to the
    global period is explicit, never silent.
    """
    deadline = (objective.get("measure") or {}).get("deadline")
    if deadline and deadline.get("status") == "valid" and deadline.get("date"):
        return {"start": global_period.get("start"), "end": deadline["date"]}, "objective", deadline
    return global_period, "global", deadline


def compute(identity=None):
    """The objectives and their indicators, ready to display."""
    config = load_objectives()
    global_period = config.get("period") or {}
    today = model.today()
    outputs = []
    for objective in config.get("objectives") or []:
        if identity and objective.get("identity") != identity:
            continue
        period, period_source, deadline = _effective_period(objective, global_period)
        kpis = []
        for kpi in (objective.get("measure") or {}).get("kpis") or []:
            value, note = _kpi_value(kpi, period)
            target_status = kpi.get("target_status", "no_target")
            kpis.append({
                "key": kpi.get("key"),
                "label": kpi.get("label"),
                "type": kpi.get("type"),
                "source": kpi.get("source", "manual"),
                "value": value,
                "measured": value is not None,
                "note": note,
                "target": kpi.get("target"),
                "target_status": target_status,
                "committed": target_status == "valid" and kpi.get("target") is not None,
                "period_bounded": bool(kpi.get("period_bounded")),
            })
        goal = (objective.get("measure") or {}).get("final_goal") or objective.get("final_goal")
        if goal is not None:
            goal_target_status = goal.get("target_status", "no_target")
            goal = dict(goal)
            goal["committed"] = goal_target_status == "valid" and goal.get("target") is not None
        outputs.append({
            "id": objective.get("id"),
            "identity": model.normalize_identity(objective.get("identity")),
            "declared_identity": objective.get("identity"),
            "title": objective.get("title"),
            "priority": objective.get("priority"),
            "description": (objective.get("description") or "").strip(),
            "source": (objective.get("measure") or {}).get("source"),
            "kpis": kpis,
            "final_goal": goal,
            "period": period,
            "period_source": period_source,
            "period_over": bool(period.get("end")) and str(period["end"]) < today,
            "deadline": deadline,
        })
    outputs.sort(key=lambda o: (o.get("priority") or 9))
    return {"period": global_period, "objectives": outputs}


def _week(end=None):
    """Monday->Sunday bounds of the week containing `end` (ISO), by default the
    current week."""
    reference = datetime.strptime(end, "%Y-%m-%d") if end else datetime.now()
    monday = reference - timedelta(days=reference.weekday())
    sunday = monday + timedelta(days=6)
    return monday.strftime("%Y-%m-%d"), sunday.strftime("%Y-%m-%d")


def _events_in(cases, event_type, start, end):
    """Each occurrence of this event falling inside the window, with its case
    of origin (to fetch other facts of the same case)."""
    found = []
    for case in cases:
        for fact in case.get("events", []):
            if fact.get("type") == event_type and model.in_period(
                    fact.get("date"), start, end):
                found.append((case, fact["date"]))
    return found


def weekly_review(end=None):
    """The review of the week, computed on the canonical events.

    Never on the text journals of memory/logs/: a fact that is not in a
    tracking registry did not happen from the OS's point of view, and a
    counted word in a log is not a measurable fact. The CLI, the views and the
    cockpit consume the same computation - one single number per fact.
    """
    start, week_end = _week(end)
    tracked = _cases("tracking") or []
    rendered = {"week": {"start": start, "end": week_end}}
    # The tracking registries: one count per event the model declares, never
    # a domain-specific list.
    rendered["tracking"] = {event: len(_events_in(tracked, event, start, week_end))
                            for event in model.TRACKING_EVENTS}
    return rendered


def general_statistics(weeks_count=12):
    """Stable synthesis for the cockpit, with a weekly trend.

    The totals stay computed by the same calculators as the Objectives view.
    The series includes the current week and the previous weeks, even when
    empty: an absence of activity is useful information in a time chart.
    """
    weeks_count = max(1, min(int(weeks_count), 52))
    objectives = compute()
    tracked = _cases("tracking") or []
    _, current_end = _week()
    sunday = datetime.strptime(current_end, "%Y-%m-%d")
    weeks = []
    for back in reversed(range(weeks_count)):
        review = weekly_review((sunday - timedelta(days=7 * back)).strftime("%Y-%m-%d"))
        weeks.append({"start": review["week"]["start"], "end": review["week"]["end"],
                      "tracking": review["tracking"]})

    return {
        "generated": model.today(),
        "objectives": objectives,
        "tracking": {"total": len(tracked)},
        "week": weekly_review(),
        "weeks": weeks,
    }
