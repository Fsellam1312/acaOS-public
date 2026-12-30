"""The templates of the four verbs (foundations of 2026-09-27, D21, W6).

Coded once, fed by data: what a routine prepares is a case of a known kind,
and what the cockpit shows is a set of screens computed here. The cockpit
computes nothing; it draws what this module returns. Onboarding picks the
screens of each loop (`view.screens` in its loop.yaml); the verb only seeds
a default choice.

Case kinds, validated when a case is written (`data` in case.json):

  session    a workout, a study block, a practice: items to tick
  menu       meals and the shopping list that goes with them
  lead       one candidate of a search: stage, contact, message, scores
  milestone  one step of something being built: status, dependencies, due
  action     one move to keep or grow what exists: idea, test, result, due
  document   free text only (the CASE.md body); no data

Screens, per verb (any loop may pick any screen):

  hunt   pipeline, funnel, comparison, followups
  train  today, week, curve, streak, menu
  build  kanban, blocked, progress
  grow   indicators, experiments, schedule
"""

import re
from datetime import date, datetime, timedelta

STAGES = ("spotted", "contacted", "talks", "won", "lost")
STATUSES = ("todo", "doing", "done", "blocked")
KINDS = ("session", "menu", "lead", "milestone", "action", "document")
SCREENS = {
    "hunt": ["pipeline", "funnel", "comparison", "followups"],
    "train": ["today", "week", "curve", "streak", "menu"],
    "build": ["kanban", "blocked", "progress"],
    "grow": ["indicators", "experiments", "schedule"],
}
ALL_SCREENS = [s for screens in SCREENS.values() for s in screens]
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
FOLLOW_UP_AFTER_DAYS = 5


class TemplateError(ValueError):
    """Case data refused before anything is written."""


def _text(value, field, required=False, limit=500):
    text = "" if value is None else str(value).strip()
    if required and not text:
        raise TemplateError("{} is required".format(field))
    return text[:limit]


def _day(value, field):
    if value in (None, ""):
        return None
    if not DAY.match(str(value)):
        raise TemplateError("{} must be YYYY-MM-DD".format(field))
    return str(value)


def _list(value, field):
    if value is None:
        return []
    if not isinstance(value, list):
        raise TemplateError("{} must be a list".format(field))
    return value


def validate(kind, data):
    """The normalized data of a case of `kind`, or TemplateError."""
    if kind not in KINDS:
        raise TemplateError("kind must be one of " + ", ".join(KINDS))
    data = data or {}
    if not isinstance(data, dict):
        raise TemplateError("data must be an object")
    if kind == "document":
        return {}
    if kind == "session":
        items = []
        for item in _list(data.get("items"), "items"):
            item = item if isinstance(item, dict) else {"text": item}
            items.append({"text": _text(item.get("text"), "item text", True),
                          "detail": _text(item.get("detail"), "item detail")})
        if not items:
            raise TemplateError("a session has at least one item")
        out = {"items": items}
        if data.get("minutes") is not None:
            out["minutes"] = int(data["minutes"])
        return out
    if kind == "menu":
        meals = []
        for meal in _list(data.get("meals"), "meals"):
            if not isinstance(meal, dict):
                raise TemplateError("a meal is an object with a name")
            meals.append({"name": _text(meal.get("name"), "meal name", True),
                          "when": _text(meal.get("when"), "meal when", limit=60),
                          "items": [_text(i, "meal item", True) for i in _list(meal.get("items"), "meal items")]})
        if not meals:
            raise TemplateError("a menu has at least one meal")
        shopping = []
        for entry in _list(data.get("shopping"), "shopping"):
            entry = entry if isinstance(entry, dict) else {"item": entry}
            shopping.append({"item": _text(entry.get("item"), "shopping item", True),
                             "qty": _text(entry.get("qty"), "shopping qty", limit=40)})
        return {"meals": meals, "shopping": shopping}
    if kind == "lead":
        stage = data.get("stage", "spotted")
        if stage not in STAGES:
            raise TemplateError("stage must be one of " + ", ".join(STAGES))
        scores = {}
        for criterion, value in (data.get("scores") or {}).items():
            if not isinstance(value, (int, float)) or not 0 <= value <= 5:
                raise TemplateError("a score is a number from 0 to 5: " + str(criterion))
            scores[_text(criterion, "criterion", True, 40)] = value
        return {"name": _text(data.get("name"), "lead name", True, 120), "stage": stage,
                "contact": _text(data.get("contact"), "contact", limit=200),
                "message": _text(data.get("message"), "message", limit=4000),
                "link": _text(data.get("link"), "link", limit=500),
                "scores": scores, "updated": _day(data.get("updated"), "updated")}
    if kind == "milestone":
        status = data.get("status", "todo")
        if status not in STATUSES:
            raise TemplateError("status must be one of " + ", ".join(STATUSES))
        return {"status": status,
                "depends_on": [_text(d, "depends_on", True, 120) for d in _list(data.get("depends_on"), "depends_on")],
                "due": _day(data.get("due"), "due")}
    return {"idea": _text(data.get("idea"), "idea", True),  # action
            "test": _text(data.get("test"), "test"),
            "result": _text(data.get("result"), "result"),
            "due": _day(data.get("due"), "due")}


def default_screens(family):
    return list(SCREENS.get(family, []))


def check_screens(screens):
    unknown = [s for s in screens if s not in ALL_SCREENS]
    if unknown:
        raise TemplateError("unknown screen(s): {} (catalog: {})".format(
            ", ".join(unknown), ", ".join(ALL_SCREENS)))
    return list(dict.fromkeys(screens))


# ------------------------------------------------------------------ screens
# Each case below is the cockpit's case: {id, title, created, kind, data,
# answers}. Each screen is a plain dict the cockpit draws as it is.

def _answer(case, key):
    return str((case.get("answers") or {}).get(key, "")).strip().lower()


def _of(cases, kind):
    return [c for c in cases if c.get("kind") == kind and c.get("data")]


def _ref(case):
    return {"id": case["id"], "title": case.get("title")}


# --- Screens: one function each, reached by name in one lookup ---------------

def _pipeline(cases, loop, today):
    leads = _of(cases, "lead")
    return {"columns": [
        {"stage": s, "cases": [dict(_ref(c), name=c["data"]["name"]) for c in leads
                               if c["data"]["stage"] == s]} for s in STAGES]}


def _funnel(cases, loop, today):
    leads = _of(cases, "lead")
    total = len(leads)

    def reached(stages):
        return sum(c["data"]["stage"] in stages for c in leads)

    steps = [("spotted", total), ("contacted", reached(STAGES[1:])),
             ("talks", reached(("talks", "won"))), ("won", reached(("won",)))]
    return {"steps": [{"stage": s, "count": n, "rate": round(n / total, 2) if total else None}
                      for s, n in steps]}


def _comparison(cases, loop, today):
    leads = _of(cases, "lead")
    criteria = sorted({k for c in leads for k in c["data"]["scores"]})
    rows = []
    for c in leads:
        scores = c["data"]["scores"]
        values = [scores[k] for k in criteria if k in scores]
        rows.append(dict(_ref(c), name=c["data"]["name"], stage=c["data"]["stage"],
                         scores=scores,
                         average=round(sum(values) / len(values), 2) if values else None))
    rows.sort(key=lambda r: -(r["average"] or 0))
    return {"criteria": criteria, "rows": rows}


def _followups(cases, loop, today):
    due = []
    for c in _of(cases, "lead"):
        if c["data"]["stage"] not in ("contacted", "talks"):
            continue
        since = c["data"].get("updated") or c.get("created")
        try:
            age = (today - datetime.strptime(since, "%Y-%m-%d").date()).days
        except (TypeError, ValueError):
            continue
        if age >= FOLLOW_UP_AFTER_DAYS:
            due.append(dict(_ref(c), name=c["data"]["name"], stage=c["data"]["stage"], days=age))
    return {"after_days": FOLLOW_UP_AFTER_DAYS, "due": sorted(due, key=lambda d: -d["days"])}


def _today(cases, loop, today):
    sessions = [c for c in _of(cases, "session") if not c.get("answered")]
    nxt = sessions[-1] if sessions else None  # cases come newest first
    return {"case": dict(_ref(nxt), items=nxt["data"]["items"],
                         minutes=nxt["data"].get("minutes")) if nxt else None}


def _week(cases, loop, today):
    start = today - timedelta(days=6)
    days = []
    for i in range(7):
        d = (start + timedelta(days=i)).isoformat()
        days.append({"date": d, "cases": [dict(_ref(c), done=_answer(c, "done") or None)
                                           for c in cases if c.get("created") == d]})
    return {"days": days}


def _curve(cases, loop, today):
    return {"key": (loop.get("view") or {}).get("chart"), "points": loop.get("series") or []}


def _streak(cases, loop, today):
    answered = [c for c in reversed(cases) if _answer(c, "done")]  # oldest first
    best = current = 0
    for c in answered:
        current = current + 1 if _answer(c, "done").startswith("yes") else 0
        best = max(best, current)
    return {"current": current, "best": best, "answered": len(answered)}


def _menu(cases, loop, today):
    menus = _of(cases, "menu")
    latest = menus[0] if menus else None
    return {"case": dict(_ref(latest), **latest["data"]) if latest else None}


def _milestones(cases):
    """The milestones, and what each one still waits on."""
    steps = _of(cases, "milestone")
    done = {c["id"] for c in steps if c["data"]["status"] == "done"} | {
        c.get("title") for c in steps if c["data"]["status"] == "done"}
    return steps, lambda c: [d for d in c["data"]["depends_on"] if d not in done]


def _kanban(cases, loop, today):
    steps, waiting = _milestones(cases)
    return {"columns": [
        {"status": s, "cases": [dict(_ref(c), due=c["data"]["due"], waiting_on=waiting(c))
                                for c in steps if c["data"]["status"] == s]} for s in STATUSES]}


def _blocked(cases, loop, today):
    steps, waiting = _milestones(cases)
    items = []
    for c in steps:
        if c["data"]["status"] == "done":
            continue
        reason = _answer(c, "blocker") and (c.get("answers") or {}).get("blocker")
        if c["data"]["status"] == "blocked" or waiting(c) or reason:
            items.append(dict(_ref(c), waiting_on=waiting(c), reason=reason or None))
    return {"items": items}


def _progress(cases, loop, today):
    steps, _ = _milestones(cases)
    return {"done": len([c for c in steps if c["data"]["status"] == "done"]), "total": len(steps)}


def _indicators(cases, loop, today):
    points = loop.get("series") or []
    values = [p["value"] for p in points]
    return {"key": (loop.get("view") or {}).get("chart"),
            "first": values[0] if values else None, "last": values[-1] if values else None,
            "change": round(values[-1] - values[0], 2) if len(values) > 1 else None,
            "target": (loop.get("view") or {}).get("target"), "points": points}


def _experiments(cases, loop, today):
    return {"items": [dict(_ref(c), **c["data"]) for c in _of(cases, "action")
                      if c["data"].get("test") or c["data"].get("result")]}


def _schedule(cases, loop, today):
    items = []
    for c in _of(cases, "action"):
        if not c["data"].get("due"):
            continue
        done = _answer(c, "done").startswith("yes")
        items.append(dict(_ref(c), due=c["data"]["due"], idea=c["data"]["idea"], done=done,
                          overdue=c["data"]["due"] < today.isoformat() and not done))
    return {"items": sorted(items, key=lambda i: i["due"])}


BUILDERS = {"pipeline": _pipeline, "funnel": _funnel, "comparison": _comparison,
            "followups": _followups, "today": _today, "week": _week, "curve": _curve,
            "streak": _streak, "menu": _menu, "kanban": _kanban, "blocked": _blocked,
            "progress": _progress, "indicators": _indicators, "experiments": _experiments,
            "schedule": _schedule}


def screen(name, cases, loop, today=None):
    if name not in BUILDERS:
        raise TemplateError("unknown screen: " + name)
    return dict({"type": name}, **BUILDERS[name](cases, loop, today or date.today()))
