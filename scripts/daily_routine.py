#!/usr/bin/env python
"""Daily routine: views, check, backup.

Every step is independent: the failure of one does not block the following
ones, and the review says which one failed rather than declaring everything
down. A file lock keeps two launches from running at the same time.

Usage:
  python scripts/daily_routine.py run
  python scripts/daily_routine.py status
  python scripts/daily_routine.py install  --time 07:30 [--tz Europe/Paris]
  python scripts/daily_routine.py inspect
  python scripts/daily_routine.py uninstall
"""

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import interpreter, journal, outcome, paths, runs, scheduler, snapshots, store  # noqa: E402

ROUTINE_NAME = "os/daily_routine"
WINDOWS_TASK_NAME = "acaOS - Daily routine"
LOCK = paths.DATA / "daily-routine"

# Every step: automation name (see config/automations.yaml), script path,
# arguments, max delay, and whether it is instrumented (logged into
# data/runs.json) so it reads here without reinventing a second computation.
# A step with a "skill" belongs to a goal pack: it only runs when that pack is
# installed (.claude/skills/), otherwise it is recorded as not applicable, not
# as a failure: a user without that pack has no step of it to fail.
STEPS = [
    {"name": "os/render_views",
     "script": "scripts/render_views.py", "args": [],
     "max_delay_s": 60},
    {"name": "os/healthcheck",
     "script": "scripts/healthcheck.py", "args": [],
     "max_delay_s": 60},
    # Added on 2026-09-20 (00:00 audit): the backup was the only recurring
    # task nothing triggered, it only left by hand before a big job. A lost
    # workday is worth more than 17 MB a day.
    {"name": "os/backup",
     "script": "scripts/backup.py", "args": ["create", "--label", "daily"],
     "max_delay_s": 300},
]

MAX_ATTEMPTS = 2       # 1 try + 1 retry
DELAY_BETWEEN_ATTEMPTS_S = 5


def _run_step(step):
    """Run a script and classify its result, with a bounded retry.

    Never blocks indefinitely: each attempt has its own timeout, and the
    number of attempts is fixed in advance (no waiting loop).
    """
    if step.get("skill") and not paths.skill_installed(step["skill"]):
        return {"name": step["name"], "outcome": outcome.NOT_APPLICABLE,
                "detail": "pack {} not installed".format(step["skill"]),
                "duration_s": 0, "attempts": 0, "pack_absent": True}
    path = paths.ROOT / step["script"]
    last_error = None
    for attempt in range(1, MAX_ATTEMPTS + 1):
        start = time.time()
        try:
            result = subprocess.run(
                [sys.executable, str(path), *step["args"]],
                cwd=str(paths.ROOT), capture_output=True, text=True,
                encoding="utf-8", timeout=step["max_delay_s"])
        except subprocess.TimeoutExpired:
            last_error = "timeout ({}s)".format(step["max_delay_s"])
            if attempt < MAX_ATTEMPTS:
                time.sleep(DELAY_BETWEEN_ATTEMPTS_S)
                continue
            return {"name": step["name"], "outcome": outcome.FAILURE,
                    "detail": last_error, "duration_s": round(time.time() - start, 1),
                    "attempts": attempt}

        duration = round(time.time() - start, 1)
        try:
            output = json.loads(result.stdout)
            raw_status = output.get("status")
            issue = outcome.normalize(raw_status) if raw_status else (
                outcome.SUCCESS if result.returncode == 0 else outcome.FAILURE)
            detail = output.get("message") or output.get("summary") or ""
        except (ValueError, AttributeError):
            issue = outcome.SUCCESS if result.returncode == 0 else outcome.FAILURE
            detail = (result.stderr or result.stdout or "")[:300]

        if issue == outcome.FAILURE and attempt < MAX_ATTEMPTS:
            last_error = detail
            time.sleep(DELAY_BETWEEN_ATTEMPTS_S)
            continue

        return {"name": step["name"], "outcome": issue, "detail": detail,
                "duration_s": duration, "attempts": attempt}

    # Should not be reached (the loop always returns), safety net.
    return {"name": step["name"], "outcome": outcome.FAILURE,
            "detail": last_error or "unknown failure", "attempts": MAX_ATTEMPTS}


def execute(args):
    started_at = datetime.now().isoformat(timespec="seconds")
    start = time.time()
    try:
        with store.lock(LOCK, timeout=2):
            # The steps write data: the undo point comes first (D11).
            snapshots.take("daily routine", "routine:daily")
            results = [_run_step(step) for step in STEPS]
    except store.LockTimeout:
        # A routine already running: do not launch a second one that would
        # double the work. This is not a routine failure, it is a refused
        # launch.
        print(json.dumps({
            "status": outcome.NOT_APPLICABLE,
            "message": "routine already running (lock held): launch refused",
        }, ensure_ascii=False))
        return outcome.exit_code(outcome.NOT_APPLICABLE)

    # A step skipped because its pack is not installed is neutral: it neither
    # makes the routine partial nor failed.
    issues = [r["outcome"] for r in results if not r.get("pack_absent")]
    if issues and all(i == outcome.SUCCESS for i in issues):
        status = outcome.SUCCESS
    elif any(i == outcome.SUCCESS for i in issues):
        status = outcome.PARTIAL
    elif all(i == outcome.NOT_APPLICABLE for i in issues):
        status = outcome.NOT_APPLICABLE
    else:
        status = outcome.FAILURE

    failures = [r["name"] for r in results if r["outcome"] == outcome.FAILURE]
    total_duration = round(time.time() - start, 1)
    runs.record(ROUTINE_NAME, status,
                "{} steps, {} failed: {}".format(
                    len(results), len(failures), ", ".join(failures) or "none"),
                {"steps": results, "started_at": started_at},
                duration_s=total_duration)

    # Traced in today's journal: on days without a Claude session, this is
    # the only thing saying the machine worked.
    journal.add_line("[{}] Daily routine: {} ({} steps, {} failed, {}s).".format(
        datetime.now().strftime("%H:%M"), status, len(results),
        len(failures), total_duration))

    print(json.dumps({
        "status": status,
        "started_at": started_at,
        "finished_at": datetime.now().isoformat(timespec="seconds"),
        "duration_s": total_duration,
        "steps": results,
    }, ensure_ascii=False, indent=2))
    return outcome.exit_code(status)


def state(args):
    """Last result of the routine, plus the real state of the Windows Scheduler.

    One does not replace the other: data/runs.json says what happened the
    last time a launch took place; schtasks says whether a launch is merely
    scheduled, and since when.
    """
    routine_result = runs.state(ROUTINE_NAME, stale_after_hours=args.stale_after_hours)
    scheduler = _query_scheduler()
    print(json.dumps({
        "routine": routine_result,
        "scheduler": scheduler,
    }, ensure_ascii=False, indent=2))
    return 0


def _console_codepage():
    """Real code page of the Windows console (schtasks never writes UTF-8).
    Queried dynamically rather than assumed: a machine in US English, French
    or German does not have the same OEM code page (437, 850, 852...), and a
    hard-coded figure would break the parsing on any machine different from
    the one tested here."""
    if sys.platform != "win32":
        return "utf-8"
    try:
        import ctypes
        return "cp{}".format(ctypes.windll.kernel32.GetOEMCP())
    except Exception:
        return "cp850"  # fallback: Western Europe


def _without_accents(text):
    import unicodedata
    return "".join(c for c in unicodedata.normalize("NFD", text)
                   if unicodedata.category(c) != "Mn").lower()


# Several possible labels per field: schtasks translates them according to
# the Windows display language, never according to config/preferences.yaml.
# The matching happens without accents and case-insensitively to survive the
# variants ("Statut" vs "État", etc.).
FIELD_LABELS = {
    "next_run": ["next run time", "prochaine execution"],
    "last_run": ["last run time", "heure de la derniere execution"],
    "last_result": ["last result", "dernier resultat"],
    "scheduled_task_state": ["scheduled task state", "statut de la tache planifiee",
                             "etat de la tache planifiee"],
}


def _query_scheduler():
    """Real state of the Windows task, never copied from a mere YAML
    declaration."""
    if sys.platform != "win32":
        # macOS and Linux: launchd or cron, through lib/acaos/scheduler.py.
        where = scheduler.available()
        if not where["available"]:
            return {"available": False, "reason": where["reason"]}
        return {"available": True, "platform": where["platform"],
                "installed": scheduler.installed(WINDOWS_TASK_NAME)}
    try:
        result = subprocess.run(
            ["schtasks", "/query", "/tn", WINDOWS_TASK_NAME, "/fo", "list", "/v"],
            capture_output=True, timeout=15)
    except (OSError, subprocess.TimeoutExpired) as exc:
        return {"available": False, "reason": str(exc)}
    output = result.stdout.decode(_console_codepage(), errors="replace")
    error = result.stderr.decode(_console_codepage(), errors="replace")
    if result.returncode != 0:
        return {"installed": False,
                "reason": "no task named '{}' in the Scheduler ({})".format(
                    WINDOWS_TASK_NAME, error.strip() or "not found")}
    raw_fields = {}
    for line in output.splitlines():
        if ":" in line:
            key, _, value = line.partition(":")
            raw_fields[_without_accents(key.strip())] = value.strip()

    def find(logical_key):
        for label in FIELD_LABELS[logical_key]:
            if label in raw_fields:
                return raw_fields[label]
        return None

    return {
        "installed": True,
        "next_run": find("next_run"),
        "last_run": find("last_run"),
        "last_result": find("last_result"),
        "scheduled_task_state": find("scheduled_task_state"),
    }


def _install_elsewhere(args):
    """macOS and Linux: launchd or cron (lib/acaos/scheduler.py). The time is
    the machine's local time."""
    where = scheduler.available()
    if not where["available"]:
        print(json.dumps({"status": outcome.NOT_APPLICABLE, "message": where["reason"]},
                         ensure_ascii=False))
        return outcome.exit_code(outcome.NOT_APPLICABLE)
    script = paths.ROOT / "scripts" / "daily_routine.py"
    try:
        done = scheduler.install(WINDOWS_TASK_NAME, [interpreter.python(), str(script), "run"],
                                 paths.ROOT, [{"at": args.time}], limit_hours=1)
    except scheduler.SchedulerError as exc:
        print(json.dumps({"status": "error", "message": str(exc)}, ensure_ascii=False))
        return 1
    status = outcome.SUCCESS if done["ok"] else outcome.FAILURE
    runs.record("os/daily_routine_install", status, done["error"] or "")
    print(json.dumps({"status": status, "time": args.time, "platform": done["platform"],
                      "error": done["error"]}, ensure_ascii=False, indent=2))
    return outcome.exit_code(status)


def install(args):
    """Registers the task. Idempotent: overwrites a task of the same name.
    Windows keeps its schtasks path, proven on real machines; macOS and
    Linux go through the scheduler layer."""
    if sys.platform != "win32":
        return _install_elsewhere(args)
    script = paths.ROOT / "scripts" / "daily_routine.py"
    # The recorded interpreter (.acaos/python-path), never whatever python
    # happened to run this install (2026-09-27).
    command = '"{}" "{}" run'.format(interpreter.python(), script)
    result = subprocess.run(
        ["schtasks", "/create", "/tn", WINDOWS_TASK_NAME, "/tr", command,
         "/sc", "DAILY", "/st", args.time, "/rl", "LIMITED", "/f"],
        capture_output=True)
    output = result.stdout.decode(_console_codepage(), errors="replace").strip()
    error = result.stderr.decode(_console_codepage(), errors="replace").strip()
    settings_output = ""
    settings_error = ""
    if result.returncode == 0:
        # schtasks creates by default a task that refuses to start on battery
        # and stops if the power source changes. On a laptop, that default
        # produced 0x800710E0 on 2026-09-14. The explicit settings make the
        # routine available at the next wake-up and bound its run to 1 h.
        settings_script = (
            "$acaSettings = New-ScheduledTaskSettingsSet "
            "-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries "
            "-StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 1); "
            "Set-ScheduledTask -TaskName 'acaOS - Daily routine' "
            "-Settings $acaSettings | Out-Null"
        )
        settings = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", settings_script],
            capture_output=True, text=True, encoding="utf-8")
        settings_output = settings.stdout.strip()
        settings_error = settings.stderr.strip()
        status = outcome.SUCCESS if settings.returncode == 0 else outcome.PARTIAL
    else:
        status = outcome.FAILURE
    detail = " | ".join(p for p in (output or error, settings_output or settings_error) if p)
    runs.record("os/daily_routine_install", status, detail)
    print(json.dumps({
        "status": status, "time": args.time, "timezone": args.tz,
        "schtasks_output": output, "schtasks_error": error,
        "settings_output": settings_output, "settings_error": settings_error,
        "note": "the time is interpreted in the Windows system timezone, not the one of "
                "config/preferences.yaml: check that both agree"
                if status in (outcome.SUCCESS, outcome.PARTIAL) else None,
    }, ensure_ascii=False, indent=2))
    return outcome.exit_code(status)


def uninstall(args):
    if sys.platform != "win32":
        done = scheduler.uninstall(WINDOWS_TASK_NAME)
        status = outcome.SUCCESS if done["ok"] else outcome.FAILURE
        print(json.dumps({"status": status, "platform": done["platform"]}, ensure_ascii=False))
        return outcome.exit_code(status)
    result = subprocess.run(
        ["schtasks", "/delete", "/tn", WINDOWS_TASK_NAME, "/f"],
        capture_output=True)
    output = result.stdout.decode(_console_codepage(), errors="replace").strip()
    error = result.stderr.decode(_console_codepage(), errors="replace").strip()
    # Already absent = idempotent, not a failure.
    norm_error = _without_accents(error)
    status = outcome.SUCCESS if result.returncode == 0 or "n'existe pas" in norm_error \
        or "cannot find" in norm_error else outcome.FAILURE
    print(json.dumps({"status": status, "schtasks_output": output,
                      "schtasks_error": error}, ensure_ascii=False))
    return outcome.exit_code(status)


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("run")
    p = sub.add_parser("status")
    p.add_argument("--stale-after-hours", type=float, default=30.0)
    p = sub.add_parser("install")
    p.add_argument("--time", required=True, help="HH:MM, local time of the machine")
    p.add_argument("--tz", default="Europe/Paris")
    sub.add_parser("inspect")
    sub.add_parser("uninstall")
    args = parser.parse_args()

    if args.cmd == "inspect":
        print(json.dumps(_query_scheduler(), ensure_ascii=False, indent=2))
        return 0

    return {"run": execute, "status": state, "install": install,
            "uninstall": uninstall}[args.cmd](args)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
