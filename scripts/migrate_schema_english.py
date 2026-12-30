#!/usr/bin/env python
"""One-time migration of the data files from the French schema to the English
schema (acaOS community template, 2026-09-25).

The first public template ships English as its canonical vocabulary. An OS
initialized with an earlier, French-speaking template holds the same data
under French keys and values; this script rewrites those files in place:

  data/runs.json                  executions->runs, horodatage->timestamp...
  data/notifications.jsonl        le/titre/corps/identite/urgence + types
  data/tasks.db                   identite column -> identity (+ values)
  config/objectifs.yaml           KPI schema keys (manual step, told)

Idempotent: replaying it changes nothing. It never invents data: unknown
values keep their French form (they stay valid input for a bilingual reader).

Usage:
  python scripts/migrate_schema_english.py [--dry-run]
"""

import argparse
import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "lib"))
from acaos import paths, store  # noqa: E402

IDENTITIES = {"musique": "music", "commun": "common"}
URGENCIES = {"faible": "low", "normale": "normal", "critique": "critical"}
NOTIFICATION_TYPES = {"regle": "rule", "sante": "health"}


def migrate_runs(dry):
    changed = False
    if not paths.RUNS.exists():
        return changed, []
    doc = store.load(paths.RUNS)
    runs_by_name = doc.pop("executions", None)
    if runs_by_name is not None:
        doc["runs"] = runs_by_name
        changed = True
    for history in doc.get("runs", {}).values():
        for entry in history:
            if entry.get("horodatage"):
                entry["timestamp"] = entry.pop("horodatage")
                changed = True
            if entry.get("statut"):
                entry["status"] = entry.pop("statut")
                changed = True
            result = entry.get("resultat")
            if result is not None:
                entry["result"] = result
                entry.pop("resultat", None)
                changed = True
            if isinstance(entry.get("result"), dict) and "erreurs" in entry["result"]:
                entry["result"]["errors"] = entry["result"].pop("erreurs")
                changed = True
    if changed and not dry:
        store.save(paths.RUNS, doc)
    return changed, ["runs: executions->runs, entry fields"]


def migrate_notifications(dry):
    changed = False
    if not paths.NOTIFICATIONS.exists():
        return changed, []
    lines = []
    for line in paths.NOTIFICATIONS.read_text(encoding="utf-8").splitlines():
        try:
            n = json.loads(line)
        except ValueError:
            lines.append(line)
            continue
        original = line
        if n.get("le"):
            n["at"] = n.pop("le")
        if n.get("titre"):
            n["title"] = n.pop("titre")
        if n.get("corps"):
            n["body"] = n.pop("corps")
        if n.get("identite"):
            n["identity"] = IDENTITIES.get(n.pop("identite"), n["identity"])
        if n.get("urgence"):
            n["urgency"] = URGENCIES.get(n.pop("urgence"), n["urgency"])
        if n.get("type") in NOTIFICATION_TYPES:
            n["type"] = NOTIFICATION_TYPES[n["type"]]
        lines.append(json.dumps(n, ensure_ascii=False))
        if json.dumps(n, ensure_ascii=False) != original:
            changed = True
    if changed and not dry:
        paths.NOTIFICATIONS.write_text("\n".join(lines) + ("\n" if lines else ""),
                                       encoding="utf-8")
    return changed, ["notifications: le/titre/corps -> at/title/body, types, urgencies"]


def migrate_tasks_db(dry):
    if not paths.TASKS_DB.exists():
        return False, []
    conn = sqlite3.connect(str(paths.TASKS_DB))
    try:
        columns = {r[1] for r in conn.execute("PRAGMA table_info(tasks)")}
        if "identity" in columns or "tasks" not in {r[0] for r in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'")}:
            return False, []
        if dry:
            return True, ["tasks.db: identite column -> identity"]
        conn.execute("ALTER TABLE tasks ADD COLUMN identity TEXT")
        if "identite" in columns:
            for row in conn.execute("SELECT id, identite FROM tasks").fetchall():
                value = row[1]
                if value:
                    conn.execute("UPDATE tasks SET identity = ? WHERE id = ?",
                                 (IDENTITIES.get(value, value), row[0]))
        conn.commit()
        return True, ["tasks.db: identite column -> identity (values translated)"]
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    results = {}
    for name, fn in (("runs", migrate_runs), ("notifications", migrate_notifications),
                     ("tasks.db", migrate_tasks_db)):
        changed, notes = fn(args.dry_run)
        results[name] = {"changed": changed, "notes": notes}

    print(json.dumps({
        "status": "success",
        "dry_run": args.dry_run,
        "results": results,
        "manual_steps": [
            "Rename config/objectifs.yaml to config/objectives.yaml and translate"
            " its KPI schema keys (see the header of the template's objectives.yaml).",
        ],
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
