"""
Tool: Task Database Manager
Purpose: SQLite CRUD operations for task tracking.
Usage: python3 scripts/task_db.py <command> [options]

Commands:
  add       Add a new task
  list      List tasks (with filters)
  complete  Mark a task as completed
  update    Update task fields
  delete    Delete a task
  stats     Show task statistics
"""

import argparse
import json
import sqlite3
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "lib"))
from acaos import model, paths  # noqa: E402

DB_PATH = paths.TASKS_DB

# A task belongs to an identity and says so. "common" is an explicit choice,
# not a default: a task without an identity must never end up broadcast to
# both activities because nobody settled it. The spaces come from
# config/spaces.yaml, read by lib/acaos/model.py.
IDENTITIES = model.TASK_IDENTITIES

# Identity values written by earlier versions of the template, and their
# English translation for the automatic migration.
LEGACY_IDENTITY_VALUES = {"musique": "music", "commun": "common"}


SCHEMA_TASKS = """
    CREATE TABLE IF NOT EXISTS tasks (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        description TEXT DEFAULT '',
        status TEXT DEFAULT 'pending',
        priority TEXT DEFAULT 'medium',
        due_date TEXT,
        project TEXT DEFAULT '',
        tags TEXT DEFAULT '',
        identity TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        completed_at TEXT
    )
"""


def get_connection():
    """Write connection: creates the table at first real use (add).

    Reserved for the commands that write (add, complete, update, delete). A
    consultation (list, stats) must never go through here: see
    get_connection_readonly().
    """
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.execute(SCHEMA_TASKS)
    _migrate_identity(conn)
    conn.commit()
    return conn


def get_connection_readonly():
    """Strictly read-only connection for list/stats: creates nothing, migrates
    nothing. Returns (connection, "ok") or (None, reason).

    Fixed on 2026-09-12: `list` called get_connection(), which can create the
    table and migrate its schema although the cockpit promises that nothing is
    written by a consultation. The SQLite `mode=ro` mode blocks any write from
    this process; `immutable=1` is deliberately avoided, because it assumes the
    file will never change, which would hide a real concurrent write (an `add`
    launched from another session while the cockpit reads).

    Possible reasons: "missing" (no file, or file without a tasks table:
    nobody wrote anything yet), "old_schema" (table without the identity
    column, migration never run), "unreadable" (corrupted file, lock,
    insufficient rights).
    """
    if not DB_PATH.exists():
        return None, "missing"
    try:
        uri = "file:{}?mode=ro".format(DB_PATH.resolve().as_posix())
        conn = sqlite3.connect(uri, uri=True)
        conn.row_factory = sqlite3.Row
        tables = {r[0] for r in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table'")}
    except sqlite3.Error as exc:
        return None, "unreadable: {}".format(exc)
    if "tasks" not in tables:
        conn.close()
        return None, "missing"
    try:
        columns = {r[1] for r in conn.execute("PRAGMA table_info(tasks)")}
    except sqlite3.Error as exc:
        conn.close()
        return None, "unreadable: {}".format(exc)
    if "identity" not in columns:
        conn.close()
        return None, "old_schema"
    return conn, "ok"


def _migrate_identity(conn):
    """Add the identity column to the bases created before this rule.

    The tasks already present keep their content: their identity is inferred
    from the tags when readable there, and left NULL otherwise. NULL means
    "never settled", not "both". A legacy French-named column (`identite`) is
    copied over and its values translated, so an existing instance upgrades
    in place.
    """
    columns = {r[1] for r in conn.execute("PRAGMA table_info(tasks)")}
    if "identity" in columns:
        return
    conn.execute("ALTER TABLE tasks ADD COLUMN identity TEXT")
    if "identite" in columns:
        for row in conn.execute("SELECT id, identite FROM tasks").fetchall():
            value = row[1]
            if value:
                value = LEGACY_IDENTITY_VALUES.get(value, value)
                conn.execute("UPDATE tasks SET identity = ? WHERE id = ?", (value, row[0]))
        return
    if "tags" not in columns:
        # Even older schema, without a tags column: nothing to infer, the
        # tasks stay explicitly without an identity rather than making the
        # migration fail.
        return
    for row in conn.execute("SELECT id, tags FROM tasks").fetchall():
        inferred = model.normalize_identity(row[1])
        if inferred != model.UNASSIGNED:
            conn.execute("UPDATE tasks SET identity = ? WHERE id = ?", (inferred, row[0]))


def add_task(args):
    """Add a new task. The identity is mandatory and explicit."""
    if args.identity not in IDENTITIES:
        print(json.dumps({"status": "error",
                          "message": "identity mandatory and explicit, among "
                                     + ", ".join(IDENTITIES)}, ensure_ascii=False))
        return
    conn = get_connection()
    conn.execute(
        """INSERT INTO tasks (title, description, priority, due_date, project, tags, identity)
           VALUES (?, ?, ?, ?, ?, ?, ?)""",
        (args.title, args.description or "", args.priority or "medium",
         args.due or None, args.project or "", args.tags or "", args.identity)
    )
    conn.commit()
    task_id = conn.execute("SELECT last_insert_rowid()").fetchone()[0]
    conn.close()
    print(json.dumps({"status": "added", "id": task_id, "title": args.title,
                      "identity": args.identity}, ensure_ascii=False))


STATE_READ_NOTE = {
    "missing": "no task base exists yet: zero real task, not a failed read",
    "old_schema": "base from a schema older than the identity column: "
                  "run 'task_db.py migrate' before reading",
}


def list_tasks(args):
    """List tasks with optional filters. Never writes, never creates."""
    conn, state = get_connection_readonly()
    if conn is None:
        # None of the three reasons silently becomes zero: a missing, old or
        # unreadable base gives an unknown count (None), not nul, even if
        # "missing" strongly suggests zero real tasks.
        print(json.dumps({
            "tasks": None,
            "count": None,
            "unassigned": None,
            "state": state,
            "note": STATE_READ_NOTE.get(state.split(":")[0],
                                        "unreadable: {}".format(state)),
        }, ensure_ascii=False, indent=2))
        return
    query = "SELECT * FROM tasks WHERE 1=1"
    params = []

    if args.status:
        query += " AND status = ?"
        params.append(args.status)
    else:
        query += " AND status != 'deleted'"

    if args.priority:
        query += " AND priority = ?"
        params.append(args.priority)

    if args.project:
        query += " AND project = ?"
        params.append(args.project)

    if args.identity:
        # "common" is visible from both spaces because someone decided so. A
        # NULL identity appears in neither.
        query += " AND identity IN (?, 'common')"
        params.append(args.identity)

    if args.due_this_week:
        today = datetime.now().strftime("%Y-%m-%d")
        week_end = (datetime.now() + timedelta(days=7)).strftime("%Y-%m-%d")
        query += " AND due_date BETWEEN ? AND ?"
        params.extend([today, week_end])

    if args.overdue:
        today = datetime.now().strftime("%Y-%m-%d")
        query += " AND due_date < ? AND status = 'pending'"
        params.append(today)

    # Sort: overdue first, then by due date, then by priority
    query += """
        ORDER BY
            CASE WHEN due_date < date('now') AND status = 'pending' THEN 0 ELSE 1 END,
            CASE WHEN due_date IS NULL THEN 1 ELSE 0 END,
            due_date,
            CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 WHEN 'low' THEN 2 ELSE 3 END
    """

    rows = conn.execute(query, params).fetchall()
    conn.close()

    tasks = [dict(row) for row in rows]
    unassigned = [t for t in tasks if not t.get("identity")]
    print(json.dumps({
        "tasks": tasks,
        "count": len(tasks),
        "unassigned": len(unassigned),
        "state": "ok",
        "note": "tasks without a settled identity, visible nowhere until they "
                "are attached" if unassigned else None,
    }, ensure_ascii=False, indent=2))


def complete_task(args):
    """Mark a task as completed."""
    conn = get_connection()
    now = datetime.now().isoformat()
    conn.execute(
        "UPDATE tasks SET status = 'completed', completed_at = ? WHERE id = ?",
        (now, args.id)
    )
    conn.commit()

    task = conn.execute("SELECT title FROM tasks WHERE id = ?", (args.id,)).fetchone()
    conn.close()

    title = task["title"] if task else "(unknown)"
    print(json.dumps({"status": "completed", "id": args.id, "title": title}))


def update_task(args):
    """Update task fields."""
    conn = get_connection()
    updates = []
    params = []

    if args.title:
        updates.append("title = ?")
        params.append(args.title)
    if args.priority:
        updates.append("priority = ?")
        params.append(args.priority)
    if args.due:
        updates.append("due_date = ?")
        params.append(args.due)
    if args.project:
        updates.append("project = ?")
        params.append(args.project)
    if args.description:
        updates.append("description = ?")
        params.append(args.description)
    if getattr(args, "identity", None):
        updates.append("identity = ?")
        params.append(args.identity)

    if not updates:
        print(json.dumps({"error": "No fields to update"}))
        return

    params.append(args.id)
    conn.execute(f"UPDATE tasks SET {', '.join(updates)} WHERE id = ?", params)
    conn.commit()
    conn.close()
    print(json.dumps({"status": "updated", "id": args.id, "fields": len(updates)}))


def delete_task(args):
    """Soft-delete a task."""
    conn = get_connection()
    conn.execute("UPDATE tasks SET status = 'deleted' WHERE id = ?", (args.id,))
    conn.commit()
    conn.close()
    print(json.dumps({"status": "deleted", "id": args.id}))


def task_stats(args):
    """Show task statistics. Never writes, never creates."""
    conn, state = get_connection_readonly()
    if conn is None:
        print(json.dumps({
            "unassigned": None, "pending": None, "completed": None,
            "overdue": None, "due_this_week": None,
            "state": state,
            "note": STATE_READ_NOTE.get(state.split(":")[0],
                                        "unreadable: {}".format(state)),
        }, ensure_ascii=False, indent=2))
        return
    stats = {
        "unassigned": conn.execute(
            "SELECT COUNT(*) FROM tasks WHERE status!='deleted' AND (identity IS NULL OR identity='')"
        ).fetchone()[0],
        "pending": conn.execute("SELECT COUNT(*) FROM tasks WHERE status='pending'").fetchone()[0],
        "completed": conn.execute("SELECT COUNT(*) FROM tasks WHERE status='completed'").fetchone()[0],
        "overdue": conn.execute(
            "SELECT COUNT(*) FROM tasks WHERE status='pending' AND due_date < date('now')"
        ).fetchone()[0],
        "due_this_week": conn.execute(
            "SELECT COUNT(*) FROM tasks WHERE status='pending' AND due_date BETWEEN date('now') AND date('now', '+7 days')"
        ).fetchone()[0],
        "state": "ok",
    }
    conn.close()
    print(json.dumps(stats, ensure_ascii=False, indent=2))


def migrate_db(args):
    """Initialize or update the schema, explicitly, never on the sidelines of
    a read.

    Replayable: no effect on an already up-to-date base. A timestamped backup
    of the existing file is made before any real schema change.
    """
    schema_before = None
    if DB_PATH.exists():
        conn_ro = sqlite3.connect(
            "file:{}?mode=ro".format(DB_PATH.resolve().as_posix()), uri=True)
        try:
            schema_before = {r[1] for r in conn_ro.execute("PRAGMA table_info(tasks)")}
        except sqlite3.Error:
            schema_before = set()
        conn_ro.close()

        if schema_before and ("identity" not in schema_before):
            backup = DB_PATH.with_name(
                DB_PATH.stem + ".pre-migration-{}.db".format(
                    datetime.now().strftime("%Y%m%d-%H%M%S")))
            backup.write_bytes(DB_PATH.read_bytes())
        else:
            backup = None
    else:
        backup = None

    conn = get_connection()  # creates the table and migrates the identity column when needed
    schema_after = {r[1] for r in conn.execute("PRAGMA table_info(tasks)")}
    conn.close()

    print(json.dumps({
        "status": "success",
        "schema_before": sorted(schema_before) if schema_before is not None else None,
        "schema_after": sorted(schema_after),
        "backup": str(backup) if backup else None,
        "changed": schema_before is not None and schema_before != schema_after,
    }, ensure_ascii=False, indent=2))


def main():
    parser = argparse.ArgumentParser(description="Task database manager")
    subparsers = parser.add_subparsers(dest="command", required=True)

    # Add
    add_p = subparsers.add_parser("add")
    add_p.add_argument("--title", required=True)
    add_p.add_argument("--description")
    add_p.add_argument("--priority", choices=["high", "medium", "low"])
    add_p.add_argument("--due")
    add_p.add_argument("--project")
    add_p.add_argument("--tags")
    add_p.add_argument("--identity", required=True, choices=list(IDENTITIES),
                       help=model.identities_hint(with_common=True) + " (explicit choice)")

    # List
    list_p = subparsers.add_parser("list")
    list_p.add_argument("--status")
    list_p.add_argument("--priority")
    list_p.add_argument("--project")
    list_p.add_argument("--identity", choices=list(model.IDENTITIES))
    list_p.add_argument("--due-this-week", action="store_true")
    list_p.add_argument("--overdue", action="store_true")

    # Complete
    comp_p = subparsers.add_parser("complete")
    comp_p.add_argument("--id", type=int, required=True)

    # Update
    upd_p = subparsers.add_parser("update")
    upd_p.add_argument("--id", type=int, required=True)
    upd_p.add_argument("--title")
    upd_p.add_argument("--description")
    upd_p.add_argument("--priority", choices=["high", "medium", "low"])
    upd_p.add_argument("--due")
    upd_p.add_argument("--project")
    upd_p.add_argument("--identity", choices=list(IDENTITIES))

    # Delete
    del_p = subparsers.add_parser("delete")
    del_p.add_argument("--id", type=int, required=True)

    # Stats
    subparsers.add_parser("stats")

    # Migrate
    subparsers.add_parser("migrate")

    args = parser.parse_args()

    commands = {
        "add": add_task,
        "list": list_tasks,
        "complete": complete_task,
        "update": update_task,
        "delete": delete_task,
        "stats": task_stats,
        "migrate": migrate_db,
    }

    commands[args.command](args)


if __name__ == "__main__":
    main()
