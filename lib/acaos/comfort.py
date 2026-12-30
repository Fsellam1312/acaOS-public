"""The comfort profile (foundations D20): how this user likes to be treated.

Emotional intelligence is a layer, not a skill: the persona reads the signals
and paces itself (context/os-voice.md), and what it learns about this person
lands here, in the user layer, in a file the user can read and correct:
context/comfort.yaml. Nothing in it is a diagnosis; it is pacing.

  pace                short | normal | detailed: how much at once
  humor               off | light | normal: the persona's one jab per answer,
                      softened or switched off
  check_ins_per_week  0 to 7: the most feedback questions the OS asks in seven
                      days (lib/acaos/asks.py); 0 means never ask
  gentle_topics       subjects to handle softly, in the user's words
  signals             what the OS learned: {seen, means, do, since}, e.g.
                      seen "short answers late at night", means "tired",
                      do "shorter answers, no new topic"
  changes             every change, dated, with its reason

The file does not exist until something is learned or set: the defaults apply.
"""

from datetime import date

from . import paths, store

PACES = ("short", "normal", "detailed")
HUMORS = ("off", "light", "normal")
DEFAULTS = {"pace": "normal", "humor": "normal", "check_ins_per_week": 2,
            "gentle_topics": []}
SETTABLE = tuple(DEFAULTS)
HEADER = ("# How you like to be treated: learned by acaOS, yours to read and correct.\n"
          "# Keys: lib/acaos/comfort.py. Change a value by hand or ask the OS;\n"
          "# delete a signal that is wrong. Nothing here is a diagnosis.\n")


class ComfortError(ValueError):
    """A change refused before anything is written."""


def _raw():
    import yaml
    try:
        return yaml.safe_load(paths.COMFORT.read_text(encoding="utf-8")) or {}
    except (OSError, ValueError):
        return {}


def _check(key, value):
    if key == "pace" and value not in PACES:
        raise ComfortError("pace must be one of " + ", ".join(PACES))
    if key == "humor" and value not in HUMORS:
        raise ComfortError("humor must be one of " + ", ".join(HUMORS))
    if key == "check_ins_per_week":
        try:
            value = int(value)
        except (TypeError, ValueError):
            raise ComfortError("check_ins_per_week must be a number from 0 to 7")
        if not 0 <= value <= 7:
            raise ComfortError("check_ins_per_week must be a number from 0 to 7")
    if key == "gentle_topics":
        if isinstance(value, str):
            value = [v.strip() for v in value.split(",")]
        if not isinstance(value, list):
            raise ComfortError("gentle_topics is a list")
        value = [str(v).strip() for v in value if str(v).strip()]
    return value


def load():
    """The profile, defaults filled in, a wrong hand-edited value replaced by
    its default rather than trusted."""
    raw = _raw()
    profile = {}
    for key, default in DEFAULTS.items():
        try:
            profile[key] = _check(key, raw[key]) if key in raw else default
        except ComfortError:
            profile[key] = default
    profile["signals"] = [s for s in raw.get("signals") or [] if isinstance(s, dict)]
    profile["changes"] = [c for c in raw.get("changes") or [] if isinstance(c, dict)]
    profile["exists"] = paths.COMFORT.exists()
    return profile


def _save(profile):
    import yaml
    doc = {k: profile[k] for k in SETTABLE}
    doc["signals"] = profile["signals"]
    doc["changes"] = profile["changes"][-50:]
    store.write_atomic(paths.COMFORT, HEADER + yaml.safe_dump(
        doc, sort_keys=False, allow_unicode=True, width=78))


def set_value(key, value, reason, today=None):
    if key not in SETTABLE:
        raise ComfortError("key must be one of " + ", ".join(SETTABLE))
    if not str(reason or "").strip():
        raise ComfortError("say why: the user reads the reason")
    profile = load()
    before, profile[key] = profile[key], _check(key, value)
    profile["changes"].append({"date": (today or date.today()).isoformat(), "key": key,
                               "from": before, "to": profile[key], "reason": str(reason)})
    _save(profile)
    return profile


def learn(seen, means, do, today=None):
    """Note a signal the OS noticed, what it takes it to mean, and what it
    will do about it."""
    fields = {"seen": seen, "means": means, "do": do}
    if any(not str(v or "").strip() for v in fields.values()):
        raise ComfortError("a signal has what was seen, what it means, and what to do")
    profile = load()
    signal = {k: str(v).strip()[:200] for k, v in fields.items()}
    signal["since"] = (today or date.today()).isoformat()
    profile["signals"].append(signal)
    profile["changes"].append({"date": signal["since"], "key": "signals",
                               "to": signal["seen"], "reason": "learned"})
    _save(profile)
    return profile


def forget(index, reason, today=None):
    """Drop a signal the user says is wrong (1-based, as `show` lists them)."""
    profile = load()
    if not 1 <= int(index) <= len(profile["signals"]):
        raise ComfortError("no signal {}".format(index))
    gone = profile["signals"].pop(int(index) - 1)
    profile["changes"].append({"date": (today or date.today()).isoformat(),
                               "key": "signals", "from": gone.get("seen"),
                               "reason": str(reason or "corrected by the user")})
    _save(profile)
    return profile
