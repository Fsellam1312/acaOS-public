"""When the OS may ask the user something (foundations D7 and D23).

Two things the OS brings up by itself, never more often than this module
allows, and never beyond the comfort profile (lib/acaos/comfort.py):

The routine offer (D7), for a user who said no to routines: asked once a
day; after 3 refusals, once a week; after 3 more, never again until the user
brings it up (`reopen`). A yes ends the offer.

Feedback on the OS itself (D23), at key moments:
  onboarding    end of hello-baby                          once ever
  tour          end of the cockpit tour                    once ever
  delivery      after a big delivery
  long-session  after 30 minutes in a row on the OS        once per session
  periodic      when nothing was asked for 14 days
At most one question a day (the two once-ever moments aside), and never more
than `check_ins_per_week` of the comfort profile in seven days; at 0 the OS
never asks. A skipped question counts as asked: the OS does not insist.

State: data/asks.json (kept out of the undo points: an undo rewinds work,
not what the user was already asked). The answers stay there, the user's
words, for whoever improves the OS.
"""

from datetime import date, datetime

from . import comfort, paths, store

ROUTINE_DAILY_UNTIL = 3
ROUTINE_WEEKLY_UNTIL = 6
WEEK_DAYS = 7
MOMENTS = ("onboarding", "tour", "delivery", "long-session", "periodic")
ONCE_EVER = ("onboarding", "tour")
LONG_SESSION_MINUTES = 30
PERIODIC_DAYS = 14


class AskError(ValueError):
    """A record refused before anything is written."""


def _load():
    doc = store.load(paths.ASKS, {})
    doc.setdefault("routine_offer", {"refusals": 0, "last_asked": None, "state": "asking"})
    doc.setdefault("feedback", [])
    return doc


def _day(value):
    try:
        return datetime.strptime(str(value)[:10], "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return None


# ------------------------------------------------------------------ routines

def routine_offer(today=None):
    """Whether to offer the routines again today, and why."""
    today = today or date.today()
    offer = _load()["routine_offer"]
    refusals = int(offer.get("refusals") or 0)
    if offer.get("state") == "accepted":
        return {"ask": False, "why": "routines accepted", "refusals": refusals}
    if offer.get("state") == "silent" or refusals >= ROUTINE_WEEKLY_UNTIL:
        return {"ask": False, "why": "silent until the user brings it up",
                "refusals": refusals}
    last = _day(offer.get("last_asked"))
    every = 1 if refusals < ROUTINE_DAILY_UNTIL else WEEK_DAYS
    ask = last is None or (today - last).days >= every
    return {"ask": ask, "refusals": refusals,
            "why": ("never asked" if last is None else
                    "asked {} day(s) ago, asked every {} day(s) after {} refusal(s)".format(
                        (today - last).days, every, refusals))}


def routine_answer(answer, today=None):
    """Record the user's answer to the routine offer: yes, no, or reopen
    (the user brings it up again after the silence)."""
    if answer not in ("yes", "no", "reopen"):
        raise AskError("answer must be yes, no or reopen")
    today = (today or date.today()).isoformat()
    doc = _load()
    offer = doc["routine_offer"]
    if answer == "yes":
        offer.update(state="accepted", last_asked=today)
    elif answer == "no":
        offer["refusals"] = int(offer.get("refusals") or 0) + 1
        offer["last_asked"] = today
        offer["state"] = "silent" if offer["refusals"] >= ROUTINE_WEEKLY_UNTIL else "asking"
    else:
        offer.update(state="asking", refusals=0, last_asked=None)
    store.save(paths.ASKS, doc)
    return routine_offer(_day(today))


# ------------------------------------------------------------------ feedback

def _session_start():
    """When the current session started: its snapshot (lib/acaos/snapshots.py)."""
    from . import snapshots
    for snap in snapshots.history(limit=10):
        if snap["source"] == "session":
            return datetime.strptime(snap["created"], "%Y-%m-%dT%H:%M:%S")
    return None


def feedback_due(moment, now=None, session_start=None):
    """Whether the OS may ask for feedback at this moment, and why not."""
    if moment not in MOMENTS:
        raise AskError("moment must be one of " + ", ".join(MOMENTS))
    now = now or datetime.now()
    asked = _load()["feedback"]
    cap = comfort.load()["check_ins_per_week"]
    if cap == 0:
        return {"ask": False, "why": "the user asked never to be asked (comfort profile)"}
    if moment in ONCE_EVER:
        if any(a.get("moment") == moment for a in asked):
            return {"ask": False, "why": "already asked once, never again"}
    elif any(_day(a.get("at")) == now.date() for a in asked):
        return {"ask": False, "why": "already asked today"}
    week = [a for a in asked if _day(a.get("at")) and (now.date() - _day(a["at"])).days < WEEK_DAYS]
    if len(week) >= cap:
        return {"ask": False, "why": "{} question(s) in seven days, the comfort profile "
                                     "allows {}".format(len(week), cap)}
    if moment == "long-session":
        start = session_start or _session_start()
        if start is None:
            return {"ask": False, "why": "no session start known"}
        minutes = int((now - start).total_seconds() // 60)
        if minutes < LONG_SESSION_MINUTES:
            return {"ask": False, "why": "{} minutes into the session".format(minutes)}
        if any(a.get("moment") == "long-session" and str(a.get("at", "")) >= start.isoformat()
               for a in asked):
            return {"ask": False, "why": "already asked in this session"}
    if moment == "periodic":
        if not asked:
            return {"ask": False, "why": "nothing asked yet: the onboarding moment comes first"}
        last = max(_day(a.get("at")) or date.min for a in asked)
        if (now.date() - last).days < PERIODIC_DAYS:
            return {"ask": False, "why": "last question {} day(s) ago".format(
                (now.date() - last).days)}
    return {"ask": True, "why": moment}


def feedback_record(moment, answer=None, skipped=False, now=None):
    """Record a question asked at `moment`: the user's answer, or skipped."""
    if moment not in MOMENTS:
        raise AskError("moment must be one of " + ", ".join(MOMENTS))
    text = str(answer or "").strip()
    if not text and not skipped:
        raise AskError("give the user's answer, or mark it skipped")
    now = now or datetime.now()
    doc = _load()
    entry = {"at": now.isoformat(timespec="seconds"), "moment": moment}
    entry.update({"skipped": True} if skipped else {"answer": text[:4000]})
    doc["feedback"].append(entry)
    store.save(paths.ASKS, doc)
    return entry


def session(now=None):
    """What the OS may bring up at the start of a session, and the comfort
    profile to pace it by."""
    now = now or datetime.now()
    from . import model
    offer = routine_offer(now.date())
    if not model.onboarded():
        offer = {"ask": False, "why": "onboarding first (hello-baby)",
                 "refusals": offer["refusals"]}
    profile = comfort.load()
    from . import loops
    try:
        due = [s["objective"] for s in loops.due()]
    except Exception:  # a broken loop must not block the session start
        due = []
    return {"routine_offer": offer, "feedback": feedback_due("periodic", now),
            # Loops no routine prepared (an agent without an unattended mode,
            # or no routine installed): offer to prepare them now.
            "loops_due": due,
            # How to pace this session (context/os-voice.md, emotional intelligence).
            "comfort": {k: profile[k] for k in ("pace", "humor", "gentle_topics", "signals")}}
