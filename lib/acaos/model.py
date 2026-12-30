"""The shared data model: identities, statuses, events, deadlines.

The rule that structures this whole file: **a status says where an entry
stands today, an event says what actually happened.** A stock is counted on
statuses, a cumulative result is counted on events. That is what keeps a
confirmation from disappearing from the confirmations count when the entry
closes.
"""

import os
import re
from datetime import datetime
from pathlib import Path

# --- Identities --------------------------------------------------------------
# A piece of data belongs to exactly one space. A missing tag is not an
# identity: it is "unassigned", and it shows.
#
# The spaces live in config/spaces.yaml (display name, technical slug,
# nature): the engine does not hardcode them. The spaces shipped as examples
# carry `example: true` there: no slug is ever recognised by its name.
# Without this file, no space is declared: the engine names none, only the
# common identity is left.
# Reading happens at import, like the paths: tests set ACAOS_ROOT then reload
# the module.
FALLBACK_SPACES = ()


def _load_spaces():
    """The spaces declared in config/spaces.yaml, as dicts, or None.

    None means "no readable file": callers then fall back to no space.
    Same parsing rule as readSpaces() in desktop/main.js.
    """
    try:
        import yaml
    except ImportError:
        return None
    override = os.environ.get("ACAOS_ROOT")
    root = Path(override).resolve() if override else Path(__file__).resolve().parents[2]
    file = root / "config" / "spaces.yaml"
    if not file.exists():
        return None
    try:
        data = yaml.safe_load(file.read_text(encoding="utf-8")) or {}
    except Exception:
        return None
    spaces, seen = [], set()
    for space in data.get("spaces") or data.get("espaces") or []:
        slug = str((space or {}).get("slug", "")).strip().lower()
        if slug and slug not in seen:
            seen.add(slug)
            entry = {"slug": slug}
            if (space or {}).get("example") is True:
                entry["example"] = True
            spaces.append(entry)
    return spaces or None


def onboarded():
    """Whether the user has made the OS theirs (the cockpit's demo mode ends).

    hello-baby writes `onboarded` in config/preferences.yaml. An install set
    up before that key existed counts too as soon as one of its spaces is not
    marked `example: true` (the template marks its own).
    """
    from . import paths
    import yaml
    try:
        prefs = yaml.safe_load(paths.PREFERENCES.read_text(encoding="utf-8")) or {}
    except Exception:
        prefs = {}
    if prefs.get("onboarded"):
        return True
    spaces = _load_spaces()
    return bool(spaces) and not all(s.get("example") for s in spaces)


def read_identities():
    """The space slugs declared in config/spaces.yaml, or none."""
    spaces = _load_spaces()
    return tuple(s["slug"] for s in spaces) if spaces else FALLBACK_SPACES


IDENTITIES = read_identities()
COMMON = "common"
TASK_IDENTITIES = IDENTITIES + (COMMON,)


def identities_hint(with_common=False):
    """The allowed identities, for an error message: "one of: a, b"."""
    if not IDENTITIES and not with_common:
        return "no space declared in config/spaces.yaml"
    return "one of: " + ", ".join(TASK_IDENTITIES if with_common else IDENTITIES)


UNASSIGNED = "unassigned"


def normalize_identity(value):
    """Make an identity explicit, or say it is not."""
    if value is None:
        return UNASSIGNED
    text = str(value).strip().lower()
    for identity in IDENTITIES:
        if identity == text or identity in re.split(r"[\s,;|]+", text):
            return identity
    return UNASSIGNED


# --- Outcomes ----------------------------------------------------------------
# The outcome is distinct from the closing. Closing an entry does not say how
# it ended; until it is known, it stays unknown.
ISSUES = ("won", "lost", "withdrawn", "no_answer", "duplicate", "unknown")

TRACKING_STATUSES = ("to_contact", "contacted", "in_discussion", "waiting",
                     "confirmed", "closed")

CERTAINTIES = ("confirmed", "probable", "to_verify")

def today():
    return datetime.now().strftime("%Y-%m-%d")


def valid_date(value):
    """A date is ISO or it is not. No silent approximate date."""
    if value in (None, ""):
        return True
    try:
        datetime.strptime(str(value), "%Y-%m-%d")
        return True
    except ValueError:
        return False


def valid_id(value):
    """Stable identifier of a tracking entry."""
    return bool(re.match(r"^[a-z0-9][a-z0-9\-]{2,63}$", str(value or "")))


def event_date(case, event):
    """Date of the first event of this type, or None when it did not happen."""
    for fact in case.get("events", []):
        if fact.get("type") == event:
            return fact.get("date")
    return None


def last_event(case, event):
    """Date of the last event of this type, or None."""
    dates = [f.get("date") for f in case.get("events", [])
             if f.get("type") == event and f.get("date")]
    return max(dates) if dates else None


def has_event(case, event):
    return event_date(case, event) is not None


def in_period(date, start, end):
    """Does a date fall inside the objectives period?

    An unknown date falls in no period: it is not counted, and it is not
    turned into a zero either.
    """
    if not date:
        return False
    if start and str(date) < str(start):
        return False
    if end and str(date) > str(end):
        return False
    return True


# --- Relational tracking ------------------------------------------------------
# A current status, dated facts, an outcome.
# Not a CRM: no commercial pipeline, no scoring, just enough to know who was
# approached, when, and what should follow.
TRACKING_EVENTS = (
    "created",     # the lead entered the registry
    "contacted",   # a message actually left
    "reply",       # the person replied
    "exchange",    # an exchange happened (call, meeting)
    "confirmed",   # the opportunity is confirmed (intro obtained, date set)
    "closed",      # the lead is closed, the outcome lives in `outcome`
)
TRACKING_UNIQUE_EVENTS = ("created", "contacted", "confirmed", "closed")

STATUS_FROM_TRACKING_EVENT = {
    "created": "to_contact",
    "contacted": "contacted",
    "reply": "in_discussion",
    "exchange": "in_discussion",
    "confirmed": "confirmed",
    "closed": "closed",
}


def add_tracking_event(entry, event, date=None, detail=""):
    """Record a fact on a tracking entry, without duplicating it or moving its
    date: a unique event counts once, a repeatable one once per day."""
    date = date or today()
    events = entry.setdefault("events", [])
    uniques = TRACKING_UNIQUE_EVENTS
    for existing in events:
        if existing.get("type") != event:
            continue
        if event in uniques or existing.get("date") == date:
            return existing, False
    fact = {"type": event, "date": date}
    if detail:
        fact["detail"] = detail
    events.append(fact)
    events.sort(key=lambda e: (e.get("date") or "",))
    return fact, True


def next_tracking_action(entry, followup_days=5):
    """Next action of a tracking entry, derived from the status."""
    status = entry.get("status")
    if status == "to_contact":
        return {"action": "Send the first message", "deadline": None}
    if status == "contacted":
        sent = last_event(entry, "contacted")
        deadline = None
        if sent:
            from datetime import datetime as _dt, timedelta as _td
            deadline = (_dt.strptime(sent, "%Y-%m-%d")
                        + _td(days=int(followup_days))).strftime("%Y-%m-%d")
        return {"action": "Follow up or move to the next contact", "deadline": deadline}
    if status == "in_discussion":
        return {"action": "Keep the exchange going", "deadline": entry.get("deadline")}
    if status == "waiting":
        return {"action": "Wait for the announced reply", "deadline": entry.get("deadline")}
    if status == "confirmed":
        return {"action": "Confirm the details", "deadline": entry.get("deadline")}
    return {"action": None, "deadline": None}
