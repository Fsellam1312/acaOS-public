"""What there is to do now, derived from the existing data.

No action is stored. They are **derived** from the tracking registries and
from the task base at every read, with a stable identifier pointing to the
original record. That is the difference between steering and a second list to
maintain: here, moving the entry forward makes the action disappear, without
anyone having to tick it somewhere.

Free tasks stay the exception: they have no other source, they live in
data/tasks.db, and they carry an explicit identity.
"""

import sqlite3

from . import model, paths, store

# Processing order: a tracked entry, with its clock, passes before a free task.
WEIGHTS = {
    "tracking": 2,
    "task": 6,
}


def _action(identifier, identity, kind, title, action, deadline=None,
            reference=None, detail=None, score=None):
    return {
        "id": identifier,
        "identity": identity,
        "kind": kind,
        "title": title,
        "action": action,
        "deadline": deadline,
        "reference": reference,
        "detail": detail,
        "weight": WEIGHTS.get(kind, 9),
        "score": score,
    }


def _from_tracking(today):
    outputs = []
    for registry, file in paths.TRACKING_REGISTRIES.items():
        if file.exists():
            outputs += _from_registry(registry, file, today)
    return outputs


def _from_registry(registry, file, today):
    outputs = []
    for entry in store.load(file).get("entries", []):
        if entry.get("status") == "closed":
            continue
        upcoming = entry.get("next_action") or {}
        if not upcoming.get("action"):
            continue
        deadline = upcoming.get("deadline")
        if deadline and deadline > today:
            continue
        title = " · ".join([p for p in (entry.get("contact"), entry.get("organization")) if p])
        outputs.append(_action(
            "{}:{}".format(registry, entry["id"]),
            model.normalize_identity(entry.get("identity")),
            "tracking", title or entry["id"], upcoming["action"], deadline,
            (entry.get("references") or [None])[0],
            "certainty: " + str(entry.get("certainty"))))
    return outputs


def _from_tasks(today):
    """The free tasks. They have no other source, they stay here."""
    if not paths.TASKS_DB.exists():
        return []
    conn = sqlite3.connect(str(paths.TASKS_DB))
    conn.row_factory = sqlite3.Row
    try:
        columns = {r[1] for r in conn.execute("PRAGMA table_info(tasks)")}
        if "identity" not in columns:
            return []
        rows = conn.execute(
            "SELECT * FROM tasks WHERE status NOT IN ('completed','cancelled','deleted')"
        ).fetchall()
    except sqlite3.Error:
        return []
    finally:
        conn.close()
    outputs = []
    for row in rows:
        identity = row["identity"] or model.UNASSIGNED
        outputs.append(_action(
            "task:{}".format(row["id"]), identity, "task",
            row["title"], row["title"], row["due_date"], None,
            row["description"] or None))
    return outputs


def derive(identity=None, today=None):
    """All the open actions, sorted by real urgency."""
    today = today or model.today()
    everything = _from_tracking(today) + _from_tasks(today)

    if identity:
        # A "common" task is visible from both sides because someone decided
        # so. An action without a settled identity appears in no space and
        # shows in the dedicated counter, not silently.
        everything = [a for a in everything if a["identity"] in (identity, "common")]

    def key(action):
        overdue = 0 if (action["deadline"] and action["deadline"] < today) else 1
        return (overdue, action["weight"], action["deadline"] or "9999",
                -(action.get("score") or 0), action["id"])

    everything.sort(key=key)
    return everything


def summary(identity=None, today=None):
    """The count per kind, for an honest overview."""
    today = today or model.today()
    actions = derive(identity, today)
    by_kind = {}
    for action in actions:
        by_kind[action["kind"]] = by_kind.get(action["kind"], 0) + 1
    orphans = [a for a in derive(None, today)
               if a["identity"] == model.UNASSIGNED]
    return {
        "today": today,
        "total": len(actions),
        "by_kind": by_kind,
        "unassigned": len(orphans),
        "actions": actions,
    }
