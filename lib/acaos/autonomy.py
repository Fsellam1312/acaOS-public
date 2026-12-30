"""How far each goal's routine goes on its own (foundations D6), and the
guard of sensitive goals (D8).

Set per goal in config/objectives.yaml, key `autonomy` ({level, target,
allowed, since}); a sub-goal follows its goal. A goal without it runs at the
default of config/preferences.yaml (`autonomy`, 1 when absent). The level
rises one step at a time toward its target; jumping steps is allowed once the
user has heard the risks of every step jumped, never on a sensitive goal.

  1 prepare  prepares only: never sends, books or buys, never writes outside
             its own loop's cases; a change to its own loop is proposed in
             the report, not applied
  2 adjust   also rewrites its own loop from the feedback (what it prepares,
             how often, what the cockpit shows), logged and undoable
  3 ready    also queues outbound actions ready to leave (a message, a
             booking request): each one leaves on one tap of the user
  4 act      also carries out alone the actions listed in `allowed` for this
             goal, and reports after; anything else stays at 3

A sensitive goal (`sensitive: true`: an addiction, mental health) stays at 1,
its difficulty is capped at 2, and no step is ever skipped: the routine is
guarded (never a prescription, help resources offered, kind tone).
"""

from datetime import date

from . import goals, paths

LEVELS = {
    1: {"name": "prepare",
        "does": "prepares only: never sends, books or buys, never writes outside "
                "its own loop; a change to the loop is proposed, not applied",
        "risk": None},
    2: {"name": "adjust",
        "does": "also rewrites its own loop from your feedback (what it prepares, "
                "how often, what the cockpit shows)",
        "risk": "the loop changes without asking first: you see why in its "
                "learning log, and one undo brings it back"},
    3: {"name": "ready",
        "does": "also queues outbound actions ready to leave (a message, a "
                "booking request); each one leaves on your single tap",
        "risk": "a tap goes fast: a message queued on a wrong basis leaves if "
                "you confirm without reading"},
    4: {"name": "act",
        "does": "also carries out alone the actions you listed for this goal, "
                "and reports after",
        "risk": "those actions leave without you: an email sent or a booking "
                "made cannot be taken back by an undo"},
}
DEFAULT = 1
SENSITIVE_LEVEL = 1
SENSITIVE_DIFFICULTY = 2
DIFFICULTIES = (1, 2, 3, 4, 5)
DEFAULT_DIFFICULTY = 3


class AutonomyError(ValueError):
    """A change refused before anything is written."""


class NeedsConfirmation(AutonomyError):
    """A jump of more than one step: the user must hear the risks first."""

    def __init__(self, risks):
        self.risks = risks
        super().__init__("jumping steps: say these risks to the user, then "
                         "confirm with accept_risk")


def _prefs():
    import yaml
    try:
        return yaml.safe_load(paths.PREFERENCES.read_text(encoding="utf-8")) or {}
    except (OSError, ValueError):
        return {}


def default_level():
    value = _prefs().get("autonomy", DEFAULT)
    return value if value in LEVELS else DEFAULT


def global_difficulty():
    value = _prefs().get("difficulty", DEFAULT_DIFFICULTY)
    return value if value in DIFFICULTIES else DEFAULT_DIFFICULTY


def effective_difficulty(o, level=None):
    """The difficulty a goal runs at: the user's, capped on a sensitive goal."""
    level = level if level in DIFFICULTIES else global_difficulty()
    return min(level, SENSITIVE_DIFFICULTY) if o.get("sensitive") is True else level


def of(o):
    """The autonomy of a goal or leaf, as the routine reads it."""
    raw = o.get("autonomy") if isinstance(o.get("autonomy"), dict) else {}
    sensitive = o.get("sensitive") is True
    level = raw.get("level") if raw.get("level") in LEVELS else default_level()
    target = raw.get("target") if raw.get("target") in LEVELS else level
    if sensitive:
        level = target = SENSITIVE_LEVEL
    target = max(target, level)
    allowed = [str(a) for a in raw.get("allowed") or []] if level == 4 else []
    nxt = level + 1 if level < target else None
    return {"level": level, "name": LEVELS[level]["name"], "does": LEVELS[level]["does"],
            "target": target, "allowed": allowed, "sensitive": sensitive,
            "difficulty": effective_difficulty(o),
            "next": dict(LEVELS[nxt], level=nxt) if nxt else None,
            "since": raw.get("since")}


def risks(current, new):
    """The risk of every step between current and new, the new one included."""
    return [{"level": n, "name": LEVELS[n]["name"], "risk": LEVELS[n]["risk"]}
            for n in range(current + 1, new + 1) if LEVELS[n]["risk"]]


def change(oid, level=None, target=None, allowed=None, sensitive=None,
           accept_risk=False, today=None):
    """Change a goal's autonomy, its target or its sensitive flag.

    Refused: a sub-goal (it follows its goal), a level above 1 on a sensitive
    goal, level 4 without any allowed action. A jump of more than one step
    raises NeedsConfirmation with its risks until accept_risk is passed;
    on a sensitive goal no jump is allowed at all.
    """
    head, doc = goals.load()
    goal, sub = goals.find(doc, oid)
    if goal is None:
        raise AutonomyError("no goal {}".format(oid))
    if sub is not None:
        raise AutonomyError("{} is a sub-goal: its autonomy is its goal's, {}".format(
            oid, goal.get("id")))
    before = of(goal)
    now_sensitive = before["sensitive"] if sensitive is None else bool(sensitive)
    new_level = before["level"] if level is None else level
    new_target = target if target is not None else max(before["target"], new_level)
    for value, name in ((new_level, "level"), (new_target, "target")):
        if value not in LEVELS:
            raise AutonomyError("{} must be one of 1 to 4".format(name))
    if now_sensitive:
        if new_level > SENSITIVE_LEVEL or (target is not None and target > SENSITIVE_LEVEL):
            raise AutonomyError("a sensitive goal stays at 1 (prepare): the routine "
                                "only prepares, never skips a step")
        new_level = new_target = SENSITIVE_LEVEL
    if new_level > before["level"] + 1 and not accept_risk:
        raise NeedsConfirmation(risks(before["level"], new_level))
    kept = (goal.get("autonomy") or {}).get("allowed") or []
    new_allowed = [str(a).strip() for a in (allowed if allowed is not None else kept)
                   if str(a).strip()]
    if new_level == 4 and not new_allowed:
        raise AutonomyError("level 4 acts alone only on the actions listed for this "
                            "goal: name at least one (allowed)")
    entry = {"level": new_level, "target": max(new_target, new_level)}
    if new_allowed:
        entry["allowed"] = new_allowed
    entry["since"] = (today or date.today()).isoformat()
    goal["autonomy"] = entry
    if now_sensitive:
        goal["sensitive"] = True
    else:
        goal.pop("sensitive", None)
    goals.save(head, doc)
    after = of(goal)
    return {"objective": oid, "before": before, "after": after,
            "skipped": after["level"] > before["level"] + 1}
