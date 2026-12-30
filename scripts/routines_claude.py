#!/usr/bin/env python
"""Routines that require judgment: the OS audit and the goal loops.

The daily routine (scripts/daily_routine.py) chains deterministic scripts.
These two routines need reasoning (preparing a deliverable, grading the
OS): they therefore launch a headless Claude Code session (`claude -p`) on
the prompt versioned in config/prompts/.

  audit          independent audit of the OS on 6 axes (scale of 2026-09-19),
                 score /100 and proposals, without modifying the OS
                 every Sunday at 12:00
  loops          the goal loops of every other objective (hunt, train,
                 build, grow: config/prompts/loop-batch.md), every night at
                 02:00, one session for all the loops that are due, and no
                 session at all when none is

What each session produces, and that the interface reads:
  data/audits/YYYY-MM-DD_HHMM.json           (see config/prompts/audit-os.md)

One single lock for both: at midnight they are scheduled together, and two
sessions reorganizing and writing the same files at the same time would step
on each other. The second waits for the first, within its delay.

Usage:
  python scripts/routines_claude.py run audit|loops
  python scripts/routines_claude.py install audit|loops ...
                                            (only the routines the user said yes to)
  python scripts/routines_claude.py status
  python scripts/routines_claude.py uninstall
"""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import agents, interpreter, loops, outcome, paths, runs, scheduler, snapshots  # noqa: E402

PROMPTS = paths.ROOT / "config" / "prompts"
JOURNALS = paths.DATA / "routines-claude"
LOCK = JOURNALS / "session.lock"
LOCK_STALE_S = 3 * 3600      # beyond that, the session holding it is dead
MAX_WAIT_S = 2 * 3600        # the second midnight routine waits for the first
MAX_SESSION_ATTEMPTS = 3     # incident of 2026-09-22: isolated 500 from the API
DELAY_BETWEEN_SESSION_ATTEMPTS_S = 5 * 60

ROUTINES = {
    "audit": {
        "name": "os/continuous_audit",
        "prompt": "audit-os.md",
        "task": "acaOS - Continuous audit",
        "max_delay_s": 90 * 60,
        # One heavy weekly audit is enough; the light deterministic check
        # stays daily in daily_routine.py.
        "triggers": [{"at": "12:00", "weekday": 6}],
    },
    "loops": {
        "name": "os/goal_loops",
        "prompt": "loop-batch.md",
        "task": "acaOS - Goal loops",
        "max_delay_s": 90 * 60,
        # Scheduled as soon as one objective runs a loop; launched only when
        # a loop is due, so a quiet night costs no Claude session.
        "loops": True,
        "triggers": [{"at": "02:00"}],
    },
}

# Tools allowed to the unsupervised session. File edits are accepted
# (acceptEdits); the shell is bound to python and a few read-or-file commands.
# The guardrail_check hook stays active on top.
ALLOWED_TOOLS = [
    "Read", "Write", "Edit", "Glob", "Grep", "TodoWrite",
    "Bash(python:*)", "Bash(python3:*)", "Bash(ls:*)", "Bash(mkdir:*)",
    "Bash(mv:*)", "Bash(cp:*)", "Bash(date:*)", "Bash(wc:*)", "Bash(head:*)",
    "Bash(cat:*)", "Bash(grep:*)", "Bash(find:*)",
    # The web: WebSearch, as config/prompts/loop-batch.md allows it. WebFetch
    # only on the sites the person declared: see allowed_tools().
    "WebSearch",
]

# A declared site is a bare domain name. Anything else (a URL, a wildcard, a
# value carrying a comma or a parenthesis) would widen the grant: ignored.
SITE = re.compile(r"^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$")


def declared_sites():
    """The sites the person declared for WebFetch (config/preferences.yaml
    `web_fetch_sites`), empty by default: the core grants no site."""
    sites = _preferences().get("web_fetch_sites") or []
    if not isinstance(sites, list):
        return []
    found = []
    for site in sites:
        site = str(site).strip().lower()
        if SITE.match(site) and site not in found:
            found.append(site)
    return found


def allowed_tools():
    """The tools of the unsupervised session: ALLOWED_TOOLS, plus WebFetch on
    each declared site and on no other."""
    return ALLOWED_TOOLS + ["WebFetch(domain:{})".format(s) for s in declared_sites()]


def _version(path):
    name = path.parent.parent.parent.name  # anthropic.claude-code-2.1.274-win32-x64
    try:
        return tuple(int(x) for x in name.split("claude-code-")[1].split("-")[0].split("."))
    except (IndexError, ValueError):
        return (0,)


def _claude():
    """Path of the claude CLI.

    Order: ACAOS_CLAUDE when set, then the most recent VS Code extension
    binary, then the PATH. Measurement of 2026-09-19: the claude.cmd of the
    PATH (hermes/node install) returns "version not compatible with Windows";
    the extension one works. Its folder changes at every update, hence the
    search rather than a hard-coded path.
    """
    force = os.environ.get("ACAOS_CLAUDE")
    if force and Path(force).exists():
        return force
    extensions = Path.home() / ".vscode" / "extensions"
    binaries = sorted(extensions.glob("anthropic.claude-code-*/resources/native-binary/claude.exe"),
                      key=_version, reverse=True)
    if binaries:
        return str(binaries[0])
    for name in ("claude.exe", "claude.cmd", "claude"):
        found = shutil.which(name)
        if found:
            return found
    return None


# ---------------------------------------------------------------- lock

def _pid_alive(pid):
    if sys.platform == "win32":
        output = subprocess.run(["tasklist", "/fi", "PID eq {}".format(pid), "/nh"],
                                capture_output=True, text=True, errors="replace")
        return str(pid) in output.stdout
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def _take_lock():
    JOURNALS.mkdir(parents=True, exist_ok=True)
    limit = time.time() + MAX_WAIT_S
    while True:
        try:
            fd = os.open(str(LOCK), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, str(os.getpid()).encode("ascii"))
            os.close(fd)
            return True
        except FileExistsError:
            try:
                age = time.time() - LOCK.stat().st_mtime
                pid = int(LOCK.read_text(encoding="ascii").strip() or 0)
            except (OSError, ValueError):
                age, pid = 0, 0
            if age > LOCK_STALE_S or (pid and not _pid_alive(pid)):
                try:
                    LOCK.unlink()
                except OSError:
                    pass
                continue
            if time.time() > limit:
                return False
            time.sleep(20)


def _release_lock():
    try:
        LOCK.unlink()
    except OSError:
        pass


# ---------------------------------------------------------------- audit report

# Scale of config/prompts/audit-os.md, adopted on 2026-09-19. The prompt owns
# it; this copy only serves to verify the produced report.
SCALE = "2026-09-19"
AUDIT_AXES = {"reliability": 25, "memory": 20, "skills": 20,
              "efficiency": 15, "security": 10, "knowledge": 10}
SEVERITY_PRICE = {"high": 5, "medium": 2, "low": 1}


def check_audit_report(path):
    """Lists the gaps between the report and the scale. Empty list = compliant."""
    try:
        r = json.loads(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return ["missing report"]
    except (OSError, ValueError):
        return ["unreadable report"]
    errors = []
    required = {
        "slot", "date", "time", "scale", "score", "previous_score",
        "axes", "summary", "verification", "findings", "fixes", "wiki",
        "economics", "next",
    }
    missing = sorted(required - set(r))
    if missing:
        errors.append("missing required fields: " + ", ".join(missing))
    if r.get("scale") != SCALE:
        errors.append("scale {!r} instead of {!r}".format(r.get("scale"), SCALE))
    axes = r.get("axes") or {}
    total = 0
    for key, out_of in AUDIT_AXES.items():
        axis = axes.get(key)
        if not isinstance(axis, dict):
            errors.append("axis {} missing".format(key))
            continue
        score = axis.get("score")
        if axis.get("out_of") != out_of:
            errors.append("{} out of {} instead of {}".format(key, axis.get("out_of"), out_of))
        if not isinstance(score, (int, float)) or not 0 <= score <= out_of:
            errors.append("score of {} outside 0..{}".format(key, out_of))
            continue
        proofs = axis.get("proofs")
        if not isinstance(proofs, list) or not proofs \
                or not all(isinstance(p, str) and p.strip() for p in proofs):
            errors.append("proofs of {} missing or invalid".format(key))
        if axis.get("capped") and score > out_of / 2:
            errors.append("{} capped but scored above half".format(key))
        total += score
    score = r.get("score")
    if not errors and (not isinstance(score, (int, float)) or abs(score - total) > 0.01):
        errors.append("score {} different from the sum of the axes {}".format(r.get("score"), total))
    for c in r.get("findings") or []:
        if c.get("axis") not in AUDIT_AXES:
            errors.append("finding {!r}: unknown axis".format(c.get("title")))
        price = SEVERITY_PRICE.get(c.get("severity"))
        if price is None or c.get("points") != -price:
            errors.append("finding {!r}: wrong severity price".format(c.get("title")))
    for key in ("verification", "findings", "fixes", "next"):
        if key in r and not isinstance(r[key], list):
            errors.append("{} must be a list".format(key))
    for fix in r.get("fixes") or []:
        if fix.get("status") != "deferred":
            errors.append("fix {!r}: an independent audit proposes without executing"
                          .format(fix.get("title")))
    if "previous_score" in r and r["previous_score"] is not None \
            and not isinstance(r["previous_score"], (int, float)):
        errors.append("previous_score must be numeric or null")
    return errors


# ---------------------------------------------------------------- run

def _is_transient_api_error(raw_output):
    """Failure on the Anthropic API side (ex: 500 Internal server error)
    rather than a logic failure inside the session itself. Seen on 2026-09-22
    at 03:03: isolated incident, never seen again, absent from the other runs
    of the night."""
    return b"API Error" in raw_output


def _preferences():
    """config/preferences.yaml, {} when absent or unreadable."""
    import yaml
    try:
        prefs = yaml.safe_load(paths.PREFERENCES.read_text(encoding="utf-8")) or {}
    except (OSError, ValueError):
        prefs = {}
    return prefs if isinstance(prefs, dict) else {}


def _agent():
    """The agent the user works with (config/preferences.yaml `agent`, written
    at onboarding); Claude Code when unset."""
    name = _preferences().get("agent") or "claude-code"
    # No silent switch (11/10, 13/10): an unknown name is kept, never replaced
    # by claude-code; _unattended() then prepares the loops for the next session.
    return name


def _unattended():
    """None when these routines can run unattended for the user's agent, else
    why not. They run through Claude Code only for now; another agent's loops
    are prepared at the start of its next session (python scripts/asks.py
    session lists them), foundations D12."""
    name = _agent()
    if name == "claude-code":
        return None
    return ("{} runs no routine unattended through acaOS yet: the due loops are "
            "prepared at the start of your next session".format(_label(name)))


def _label(name):
    known = [a for a in agents.AGENTS if a["name"] == name]
    return known[0]["label"] if known else name


def _applicable(routine):
    """A routine tied to a goal pack only applies while that pack is installed;
    the goal loops routine, while at least one objective runs a loop."""
    if routine.get("loops"):
        return bool(loops.objectives())
    return not routine.get("skill") or paths.skill_installed(routine["skill"])


def _why_not(routine):
    if routine.get("loops"):
        return "no objective runs a goal loop"
    return "pack {} not installed".format(routine["skill"])


def execute(args):
    routine = ROUTINES[args.routine]
    if _unattended():
        detail = _unattended()
        runs.record(routine["name"], outcome.NOT_APPLICABLE, detail)
        print(json.dumps({"status": outcome.NOT_APPLICABLE, "message": detail}))
        return outcome.exit_code(outcome.NOT_APPLICABLE)
    try:  # P2-208 (J04e): _applicable reads the plan too
        applicable = _applicable(routine)
        nothing_due = applicable and routine.get("loops") and not loops.due()
    except loops.LoopError as exc:  # a broken plan is a logged failure, not a traceback
        detail = "goal loops not run, the plan must be fixed: {}".format(exc)
        runs.record(routine["name"], outcome.FAILURE, detail)
        print(json.dumps({"status": outcome.FAILURE, "message": detail}))
        return outcome.exit_code(outcome.FAILURE)
    if not applicable:
        detail = _why_not(routine)
        runs.record(routine["name"], outcome.NOT_APPLICABLE, detail)
        print(json.dumps({"status": outcome.NOT_APPLICABLE, "message": detail}))
        return outcome.exit_code(outcome.NOT_APPLICABLE)
    if nothing_due:
        detail = "no goal loop is due tonight"
        runs.record(routine["name"], outcome.NOT_APPLICABLE, detail)
        print(json.dumps({"status": outcome.NOT_APPLICABLE, "message": detail}))
        return outcome.exit_code(outcome.NOT_APPLICABLE)
    claude = _claude()
    if not claude:
        runs.record(routine["name"], outcome.FAILURE, "claude CLI not found in the PATH")
        print(json.dumps({"status": outcome.FAILURE, "message": "claude CLI not found"}))
        return outcome.exit_code(outcome.FAILURE)

    start = datetime.now()
    slot = start.strftime("%Y-%m-%d_%H%M")
    prompt = (PROMPTS / routine["prompt"]).read_text(encoding="utf-8")
    prompt = prompt.replace("{{SLOT}}", slot).replace(
        "{{DATE}}", start.strftime("%Y-%m-%d")).replace("{{TIME}}", start.strftime("%H:%M"))

    if not _take_lock():
        runs.record(routine["name"], outcome.NOT_APPLICABLE,
                    "another session has held the lock for more than 2 h")
        print(json.dumps({"status": outcome.NOT_APPLICABLE, "message": "lock held"}))
        return outcome.exit_code(outcome.NOT_APPLICABLE)

    # Nothing is irreversible (D11): no snapshot, no session. A routine that
    # writes while nothing can bring the files back breaks the promise.
    try:
        snapshots.take("routine " + args.routine, "routine:" + args.routine)
    except Exception as exc:
        _release_lock()
        detail = "no snapshot, session not started: {}".format(exc)
        runs.record(routine["name"], outcome.FAILURE, detail)
        print(json.dumps({"status": outcome.FAILURE, "message": detail}))
        return outcome.exit_code(outcome.FAILURE)

    journal = JOURNALS / "{}_{}.log".format(slot, args.routine)
    code = None
    try:
        with open(journal, "wb") as output:
            for attempt in range(1, MAX_SESSION_ATTEMPTS + 1):
                if attempt > 1:
                    header = "\n=== attempt {}/{}, after {} min (transient API error) ===\n".format(
                        attempt, MAX_SESSION_ATTEMPTS, DELAY_BETWEEN_SESSION_ATTEMPTS_S // 60)
                    output.write(header.encode("utf-8"))
                try:
                    # Prompt passed as UTF-8 bytes on stdin: as an argument,
                    # the Windows command line would truncate and re-encode it.
                    result = subprocess.run(
                        [claude, "-p", "--permission-mode", "acceptEdits",
                         "--allowedTools", ",".join(allowed_tools()),
                         "--output-format", "text"],
                        input=prompt.encode("utf-8"), cwd=str(paths.ROOT),
                        capture_output=True, timeout=routine["max_delay_s"])
                    code = result.returncode
                    raw = result.stdout + result.stderr
                except subprocess.TimeoutExpired:
                    code = None
                    raw = b""
                output.write(raw)
                output.flush()
                # Retry only on an API-side failure (ex: 500 Internal server
                # error), never on a timeout nor on a logic failure inside the
                # session: retrying those would change nothing.
                if code == 0 or not (code is not None and _is_transient_api_error(raw)):
                    break
                if attempt < MAX_SESSION_ATTEMPTS:
                    time.sleep(DELAY_BETWEEN_SESSION_ATTEMPTS_S)
    finally:
        _release_lock()

    duration = round((datetime.now() - start).total_seconds() / 60, 1)
    if code is None:
        status, detail = outcome.FAILURE, "timeout ({} min)".format(routine["max_delay_s"] // 60)
    elif code == 0:
        status, detail = outcome.SUCCESS, "session finished in {} min".format(duration)
    else:
        status, detail = outcome.FAILURE, "claude returned code {}".format(code)
    if status == outcome.SUCCESS and args.routine == "audit":
        errors = check_audit_report(paths.DATA / "audits" / "{}.json".format(slot))
        if errors:
            status, detail = outcome.PARTIAL, "audit report not compliant: " + " ; ".join(errors)
    runs.record(routine["name"], status, detail,
                {"slot": slot, "journal": paths.rel(journal), "attempts": attempt},
                duration_s=(datetime.now() - start).total_seconds())
    print(json.dumps({"status": status, "message": detail, "journal": str(journal)},
                     ensure_ascii=False))
    return outcome.exit_code(status)


# ---------------------------------------------------------------- scheduler
# Windows, macOS and Linux through lib/acaos/scheduler.py. The triggers of
# ROUTINES are neutral ({"at": "HH:MM"}, "weekday" 0 for Monday).

def _powershell(script):
    return subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
                          capture_output=True, text=True, encoding="utf-8", errors="replace")


def install(args):
    """Schedule the named routines, only those: the user says yes to each
    (beta feedback of 2026-09-27: routines installed by default). A routine
    whose pack is absent is never scheduled, and a task a previous install
    left for it is removed."""
    names = args.routines
    unknown = [n for n in names if n not in ROUTINES]
    if not names or unknown:
        print(json.dumps({"status": "error", "message": (
            "unknown routine: " + ", ".join(unknown) if unknown else
            "name the routines the user said yes to") + " (choices: " + ", ".join(sorted(ROUTINES)) + ")"}))
        return 1
    if _unattended():
        print(json.dumps({"status": outcome.NOT_APPLICABLE, "message": _unattended()}))
        return outcome.exit_code(outcome.NOT_APPLICABLE)
    where = scheduler.available()
    if not where["available"]:
        print(json.dumps({"status": outcome.NOT_APPLICABLE, "message": where["reason"]}))
        return outcome.exit_code(outcome.NOT_APPLICABLE)
    script = paths.ROOT / "scripts" / "routines_claude.py"
    report = []
    for key in names:
        routine = ROUTINES[key]
        try:  # P2-215 (J04f): a broken plan is a readable failure, not a traceback
            applicable = _applicable(routine)
        except loops.LoopError as exc:
            detail = "goal loops not installed, the plan must be fixed: {}".format(exc)
            report.append({"task": routine["task"], "status": outcome.FAILURE, "error": detail})
            runs.record(routine["name"] + "_install", outcome.FAILURE, detail[:300])
            continue
        if not applicable:
            scheduler.uninstall(routine["task"])
            report.append({"task": routine["task"], "status": outcome.NOT_APPLICABLE,
                           "error": None, "detail": _why_not(routine)})
            continue
        done = scheduler.install(routine["task"], [interpreter.python(), str(script), "run", key],
                                 paths.ROOT, routine["triggers"], limit_hours=3,
                                 logs=JOURNALS)
        status = outcome.SUCCESS if done["ok"] else outcome.FAILURE
        report.append({"task": routine["task"], "status": status, "error": done["error"]})
        runs.record(routine["name"] + "_install", status, (done["error"] or "")[:300])
    status = (outcome.SUCCESS
              if all(b["status"] in (outcome.SUCCESS, outcome.NOT_APPLICABLE) for b in report)
              else outcome.FAILURE)
    print(json.dumps({"status": status, "platform": where["platform"], "tasks": report},
                     ensure_ascii=False, indent=2))
    return outcome.exit_code(status)


def _windows_detail(task):
    r = _powershell(
        "$i = Get-ScheduledTaskInfo -TaskName '{0}' -ErrorAction Stop; "
        "[pscustomobject]@{{next=$i.NextRunTime.ToString('s'); "
        "last=$i.LastRunTime.ToString('s'); result=$i.LastTaskResult}} "
        "| ConvertTo-Json".format(task))
    try:
        return json.loads(r.stdout) if r.returncode == 0 else {"installed": False}
    except ValueError:
        return {"installed": False}


def state(args):
    output = {}
    for key, routine in ROUTINES.items():
        if scheduler.platform() == "windows":
            scheduled = _windows_detail(routine["task"])
        else:
            scheduled = {"installed": scheduler.installed(routine["task"])}
        output[key] = {"routine": runs.state(routine["name"]), "scheduler": scheduled}
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


def uninstall(args):
    for routine in ROUTINES.values():
        scheduler.uninstall(routine["task"])
    print(json.dumps({"status": outcome.SUCCESS}))
    return 0


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("run")
    p.add_argument("routine", choices=sorted(ROUTINES))
    sub.add_parser("install").add_argument("routines", nargs="*",
                                            help="the routines the user said yes to")
    sub.add_parser("status")
    sub.add_parser("uninstall")
    args = parser.parse_args()
    return {"run": execute, "install": install, "status": state,
            "uninstall": uninstall}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
