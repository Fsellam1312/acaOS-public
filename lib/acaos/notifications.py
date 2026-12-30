"""What happened on the OS while the user was away.

Scripts and routines write here; the shell (desktop/) reads, and keeps on its
side what was read (in its user folder, not in data/). One notification per
event that counts: an audit report, a failed routine, a learned rule, a
failed health check.
Nothing for what goes well and changes nothing (a successful backup, a
journal line).

Never blocking: a notification that fails to write does not break the script
asking for it (same guarantee as lib/acaos/runs.py).

File: data/notifications.jsonl, one notification per line.
"""

import json
import random
from datetime import datetime

from . import model, outcome, paths, store

TYPES = ("audit", "routine", "rule", "health")
URGENCIES = ("low", "normal", "critical")
# `common`: every space of the shell sees it.
IDENTITIES = model.IDENTITIES + ("common",)
MAX_LINES = 500
MAX_TITLE = 120
MAX_BODY = 400


def valid_link(link):
    """`app:<key>` (a shell application) or `file:<path relative to the
    project>`. The shell revalidates: this only discards the obvious."""
    if link is None:
        return True
    if not isinstance(link, str) or len(link) > 300:
        return False
    if link.startswith("app:"):
        return link[4:].replace("-", "").replace("_", "").isalnum()
    if link.startswith("file:"):
        path = link[5:].replace("\\", "/")
        return bool(path) and not path.startswith("/") and ".." not in path.split("/") \
            and ":" not in path
    return False


def read(limit=200):
    """The latest notifications, oldest first. A damaged line is ignored,
    never a reason to lose everything."""
    if not paths.NOTIFICATIONS.exists():
        return []
    outputs = []
    for line in paths.NOTIFICATIONS.read_text(encoding="utf-8").splitlines():
        try:
            n = json.loads(line)
        except ValueError:
            continue
        if isinstance(n, dict) and n.get("id"):
            outputs.append(n)
    return outputs[-limit:]


def _unique_id(now, taken):
    """Second stamp plus a 16-bit suffix, never one already in the file.

    A random suffix alone collided: 30 notifications in the same second clash
    about once in 150 runs (CI failure of 2026-09-27), and the shell marks
    notifications as read by id, so a clash hid one. Called under the lock,
    so `taken` is the whole file.
    """
    stamp = now.strftime("%Y%m%dT%H%M%S")
    suffix = random.randrange(0x10000)
    while "{}-{:04x}".format(stamp, suffix) in taken:
        suffix = (suffix + 1) % 0x10000
    return "{}-{:04x}".format(stamp, suffix)


def notify(type_, title, body="", link=None, identity=None, urgency="normal",
           key=None):
    """Add a notification. `key`: the same key is written only once (a replayed
    script does not notify twice). Returns {"notified": bool, ...}.
    Without an identity: common."""
    if identity is None:
        identity = "common"
    if type_ not in TYPES:
        return {"notified": False, "error": "unknown type: {}".format(type_)}
    if urgency not in URGENCIES or identity not in IDENTITIES:
        return {"notified": False, "error": "unknown urgency or identity"}
    if not str(title).strip():
        return {"notified": False, "error": "empty title"}
    if not valid_link(link):
        return {"notified": False, "error": "invalid link: {}".format(link)}
    try:
        with store.lock(paths.NOTIFICATIONS):
            existing = read(MAX_LINES)
            if key and any(n.get("key") == key for n in existing):
                return {"notified": False, "reason": "already notified"}
            now = datetime.now()
            notif = {
                "id": _unique_id(now, {n["id"] for n in existing}),
                "at": now.strftime("%Y-%m-%dT%H:%M:%S"),
                "type": type_,
                "title": str(title).strip()[:MAX_TITLE],
                "body": str(body or "").strip()[:MAX_BODY],
                "link": link,
                "identity": identity,
                "urgency": urgency,
            }
            if key:
                notif["key"] = str(key)[:200]
            lines = existing + [notif]
            text = "".join(json.dumps(n, ensure_ascii=False) + "\n" for n in lines[-MAX_LINES:])
            store.write_atomic(paths.NOTIFICATIONS, text)
    except Exception as exc:  # a notification must never break a workflow
        return {"notified": False, "error": str(exc)}
    return {"notified": True, "id": notif["id"]}


def _report(path):
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        return doc if isinstance(doc, dict) else {}
    except (OSError, ValueError):
        return {}


def report_run(name, status, detail, result, timestamp):
    """Translate a logged run (lib/acaos/runs.py) into a notification, when it
    changes something for the user. An ordinary success notifies nothing: only
    a failed or partial routine and an audit report count."""
    state = outcome.normalize(status)
    result = result if isinstance(result, dict) else {}
    slot = result.get("slot")

    if state in (outcome.PARTIAL, outcome.FAILURE):
        # A partial daily routine means the health check has something to say:
        # its own type.
        kind = "health" if name.startswith("os/daily_routine") else "routine"
        word = "failed" if state == outcome.FAILURE else "partial"
        return notify(kind, "Routine {}: {}".format(word, name), detail,
                      "app:automations", identity="common",
                      urgency="critical" if state == outcome.FAILURE else "normal",
                      key="run-{}-{}".format(name, timestamp))
    if state != outcome.SUCCESS:
        return None

    if name == "os/continuous_audit" and slot:
        report = _report(paths.DATA / "audits" / "{}.json".format(slot))
        body = ""
        if report.get("score") is not None:
            body = "Score {}/100".format(report["score"])
            if report.get("previous_score") is not None:
                body += " (previous {})".format(report["previous_score"])
        return notify("audit", "Audit report ready", body or str(detail),
                      "file:data/audits/{}.json".format(slot), identity="common",
                      key="audit-{}".format(slot))
    return None
