"""One scheduler for the three platforms (foundations of 2026-09-27, D13, W5).

A routine says what to run and when, in neutral terms; this module turns it
into the platform's own scheduler:

  Windows  Task Scheduler, through PowerShell Register-ScheduledTask: runs on
           battery, catches a missed slot up on wake, bounded in time
  macOS    a launchd agent (~/Library/LaunchAgents/com.acaos.<slug>.plist):
           a slot missed while asleep runs at wake
  Linux    the user's crontab, one line per trigger, tagged `# acaos:<slug>`
           so install and uninstall only ever touch their own lines

A trigger is {"at": "HH:MM"} (every day) or {"at": "HH:MM", "weekday": 0-6}
(0 is Monday). The builders are pure functions, testable on any platform;
the side effects go through `run`, which tests replace.

Nothing is installed by default: a routine only gets scheduled when the user
said yes (foundations D6).
"""

import os
import plistlib
import re
import subprocess
import sys
from pathlib import Path

WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
AT = re.compile(r"^([01]\d|2[0-3]):([0-5]\d)$")


class SchedulerError(ValueError):
    """A schedule refused before anything is installed."""


def platform():
    if sys.platform == "win32":
        return "windows"
    if sys.platform == "darwin":
        return "macos"
    return "linux"


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def _check(triggers):
    if not triggers:
        raise SchedulerError("a routine needs at least one trigger")
    for t in triggers:
        if not AT.match(str(t.get("at", ""))):
            raise SchedulerError("trigger time must be HH:MM: {}".format(t))
        if t.get("weekday") is not None and t["weekday"] not in range(7):
            raise SchedulerError("weekday must be 0 (Monday) to 6: {}".format(t))


def _hm(t):
    h, m = t["at"].split(":")
    return int(h), int(m)


# ------------------------------------------------------------------ builders

def _ps_quote(text):
    return "'" + str(text).replace("'", "''") + "'"


def windows_script(name, argv, cwd, triggers, limit_hours=3):
    _check(triggers)
    trig = []
    for t in triggers:
        if t.get("weekday") is None:
            trig.append("(New-ScheduledTaskTrigger -Daily -At {})".format(t["at"]))
        else:
            trig.append("(New-ScheduledTaskTrigger -Weekly -DaysOfWeek {} -At {})".format(
                WEEKDAYS[t["weekday"]], t["at"]))
    arguments = " ".join('"{}"'.format(a) for a in argv[1:])
    return (
        "$a = New-ScheduledTaskAction -Execute {exe} -Argument {args} -WorkingDirectory {cwd}; "
        "$t = @({trig}); "
        "$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries "
        "-StartWhenAvailable -MultipleInstances IgnoreNew "
        "-ExecutionTimeLimit (New-TimeSpan -Hours {hours}); "
        "Register-ScheduledTask -TaskName {name} -Action $a -Trigger $t -Settings $s "
        "-Description {desc} -Force | Out-Null"
    ).format(exe=_ps_quote(argv[0]), args=_ps_quote(arguments), cwd=_ps_quote(cwd),
             trig=", ".join(trig), hours=int(limit_hours), name=_ps_quote(name),
             desc=_ps_quote("acaOS: " + name))


def launchd_plist(name, argv, cwd, triggers, logs):
    _check(triggers)
    intervals = []
    for t in triggers:
        h, m = _hm(t)
        slot = {"Hour": h, "Minute": m}
        if t.get("weekday") is not None:
            slot["Weekday"] = (t["weekday"] + 1) % 7  # launchd: 0 is Sunday
        intervals.append(slot)
    return plistlib.dumps({
        "Label": "com.acaos." + slug(name),
        "ProgramArguments": [str(a) for a in argv],
        "WorkingDirectory": str(cwd),
        "StartCalendarInterval": intervals,
        "StandardOutPath": str(Path(logs) / (slug(name) + ".log")),
        "StandardErrorPath": str(Path(logs) / (slug(name) + ".log")),
    })


def _sh_quote(text):
    return "'" + str(text).replace("'", "'\\''") + "'"


def cron_lines(name, argv, cwd, triggers):
    _check(triggers)
    tag = "# acaos:" + slug(name)
    command = "cd {} && {}".format(_sh_quote(cwd), " ".join(_sh_quote(a) for a in argv))
    lines = []
    for t in triggers:
        h, m = _hm(t)
        dow = "*" if t.get("weekday") is None else str((t["weekday"] + 1) % 7)
        lines.append("{} {} * * {} {} {}".format(m, h, dow, command, tag))
    return lines


def without_tag(crontab, name):
    tag = "# acaos:" + slug(name)
    return [line for line in crontab.splitlines() if not line.rstrip().endswith(tag)]


# ------------------------------------------------------------------ effects

def run(argv, stdin=None):
    """The one place a scheduler command runs (tests replace it). A command
    missing from the machine is a failed run, not a crash: a minimal Linux
    has no crontab until cron is installed."""
    try:
        return subprocess.run(argv, input=stdin, capture_output=True, text=True,
                              encoding="utf-8", errors="replace")
    except OSError as exc:
        return subprocess.CompletedProcess(argv, 127, "", "{}: {}".format(argv[0], exc))


def _launch_agents():
    return Path.home() / "Library" / "LaunchAgents"


def _plist_path(name):
    return _launch_agents() / ("com.acaos." + slug(name) + ".plist")


def _crontab():
    listed = run(["crontab", "-l"])
    # "no crontab for user" is an empty crontab, not an error.
    return listed.stdout if listed.returncode == 0 else ""


def available():
    """Whether this machine has the scheduler this module drives, and why not."""
    kind = platform()
    try:
        if kind == "windows":
            ok = run(["powershell.exe", "-NoProfile", "-Command", "exit 0"]).returncode == 0
        elif kind == "macos":
            ok = run(["launchctl", "help"]).returncode in (0, 1)
        else:
            ok = run(["crontab", "-l"]).returncode in (0, 1)
    except OSError:
        ok = False
    reasons = {"windows": "PowerShell not found", "macos": "launchctl not found",
               "linux": "crontab not found: install cron (cronie on Fedora and Arch)"}
    return {"platform": kind, "available": ok, "reason": None if ok else reasons[kind]}


def install(name, argv, cwd, triggers, limit_hours=3, logs=None):
    """Schedule `argv` under `name`, replacing a previous install of it."""
    kind = platform()
    if kind == "windows":
        r = run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                 windows_script(name, argv, cwd, triggers, limit_hours)])
        return {"platform": kind, "ok": r.returncode == 0, "error": r.stderr.strip()[:400] or None}
    if kind == "macos":
        plist = _plist_path(name)
        plist.parent.mkdir(parents=True, exist_ok=True)
        logs = Path(logs or Path(cwd) / "data" / "routines-claude")
        logs.mkdir(parents=True, exist_ok=True)
        plist.write_bytes(launchd_plist(name, argv, cwd, triggers, logs))
        domain = "gui/{}".format(os.getuid())
        run(["launchctl", "bootout", domain, str(plist)])
        r = run(["launchctl", "bootstrap", domain, str(plist)])
        return {"platform": kind, "ok": r.returncode == 0, "error": r.stderr.strip()[:400] or None,
                "file": str(plist)}
    kept = without_tag(_crontab(), name)
    new = "\n".join(kept + cron_lines(name, argv, cwd, triggers)) + "\n"
    r = run(["crontab", "-"], stdin=new)
    return {"platform": kind, "ok": r.returncode == 0, "error": r.stderr.strip()[:400] or None}


def uninstall(name):
    kind = platform()
    if kind == "windows":
        r = run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                 "Unregister-ScheduledTask -TaskName {} -Confirm:$false "
                 "-ErrorAction SilentlyContinue".format(_ps_quote(name))])
        return {"platform": kind, "ok": r.returncode == 0}
    if kind == "macos":
        plist = _plist_path(name)
        if plist.exists():
            run(["launchctl", "bootout", "gui/{}".format(os.getuid()), str(plist)])
            plist.unlink()
        return {"platform": kind, "ok": True}
    current = _crontab()
    kept = without_tag(current, name)
    if kept != current.splitlines():
        r = run(["crontab", "-"], stdin="\n".join(kept) + "\n")
        return {"platform": kind, "ok": r.returncode == 0}
    return {"platform": kind, "ok": True}


def installed(name):
    """Whether the routine is scheduled on this machine."""
    kind = platform()
    if kind == "windows":
        r = run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                 "Get-ScheduledTask -TaskName {} -ErrorAction Stop | Out-Null".format(
                     _ps_quote(name))])
        return r.returncode == 0
    if kind == "macos":
        return _plist_path(name).exists()
    return any(line.rstrip().endswith("# acaos:" + slug(name))
               for line in _crontab().splitlines())


def acaos_tasks():
    """Every acaOS task scheduled on this machine, with the program it runs:
    [{"name", "program"}]. Also the ones no current routine declares (an
    old "exceptional batch" left behind), so the health check can see what
    really runs at night."""
    kind = platform()
    found = []
    if kind == "windows":
        r = run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
                 "Get-ScheduledTask -TaskName 'acaOS*' -ErrorAction SilentlyContinue | "
                 "ForEach-Object { [pscustomobject]@{name=$_.TaskName; "
                 "program=$_.Actions[0].Execute} } | ConvertTo-Json -Compress"])
        try:
            import json
            data = json.loads(r.stdout) if r.returncode == 0 and r.stdout.strip() else []
        except ValueError:
            data = []
        for item in (data if isinstance(data, list) else [data]):
            found.append({"name": item.get("name"), "program": str(item.get("program", "")).strip('"')})
    elif kind == "macos":
        for plist in sorted(_launch_agents().glob("com.acaos.*.plist")):
            try:
                doc = plistlib.loads(plist.read_bytes())
                found.append({"name": doc.get("Label"), "program": doc["ProgramArguments"][0]})
            except (ValueError, KeyError, IndexError, OSError):
                found.append({"name": plist.name, "program": None})
    else:
        for line in _crontab().splitlines():
            body, tag, name = line.rpartition("# acaos:")
            if not tag:
                continue
            import shlex
            try:
                words = shlex.split(body)
            except ValueError:
                words = []
            program = words[words.index("&&") + 1] if "&&" in words[:-1] else None
            found.append({"name": name.strip(), "program": program})
    return found
