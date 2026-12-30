"""The one Python acaOS runs on (foundations of 2026-09-27, W5).

The installer creates a virtual environment of its own, .venv/ at the root,
and records its interpreter in .acaos/python-path: one path, in one file.
Everything that runs acaOS then lands on it, whatever `python` the PATH
finds first. A beta tester's machine showed why: another AI agent had put
its own Node and Python venv first on the PATH, so acaOS's tests, health
check and four scheduled tasks all ran on that tool's interpreter, and
packages acaOS imports worked only because that tool had installed them.
Uninstalling it would have broken acaOS without a word.

`ensure()` runs first when a script imports acaos: when the running
interpreter is not the recorded one, the script is started again on the
recorded one, with the same arguments, stdin and environment. Standard
library only: it runs before any package can be trusted.

Nothing happens when no interpreter is recorded (before the installer runs,
and in the tests' disposable copies), when the recorded one is missing (the
health check reports it), or for code run with `python -c`.
"""

import os
import subprocess
import sys
from pathlib import Path

RECORD = Path(".acaos") / "python-path"
GUARD = "ACAOS_INTERPRETER_SET"


def root():
    override = os.environ.get("ACAOS_ROOT")
    return Path(override).resolve() if override else Path(__file__).resolve().parents[2]


def recorded(base=None):
    """The recorded interpreter, or None."""
    file = Path(base or root()) / RECORD
    try:
        text = file.read_text(encoding="utf-8-sig").strip()
    except OSError:
        return None
    return Path(text) if text else None


def same(a, b):
    try:
        return os.path.samefile(str(a), str(b))
    except OSError:
        return False


def venv_of(executable):
    """The virtual environment an interpreter belongs to, or None. Found by
    its pyvenv.cfg: a venv's python is a link to the base one, so comparing
    the executables says "same file" for two different environments."""
    exe = Path(str(executable))
    for folder in (exe.parent.parent, exe.parent):
        if (folder / "pyvenv.cfg").exists():
            return folder
    return None


def running(target):
    """Whether this process runs on the `target` interpreter: in its venv
    when it has one (compared by sys.prefix), else as the same file."""
    env = venv_of(target)
    if env is not None:
        try:
            return os.path.samefile(sys.prefix, str(env))
        except OSError:
            return False
    return same(sys.executable, target)


def python(base=None):
    """The interpreter to schedule and to launch: the recorded one when it
    exists, else the running one."""
    target = recorded(base)
    return str(target) if target and target.exists() else sys.executable


def ensure():
    """Start the running script again on the recorded interpreter, if needed."""
    if os.environ.pop(GUARD, None):
        # We are the process started again: never loop, and do not hand the
        # marker to our children (a `python` they run from the PATH must be
        # switched too).
        return
    target = recorded()
    if target is None or not target.exists() or running(target):
        return
    script = sys.argv[0] if sys.argv else ""
    if not script or not os.path.isfile(script):
        return  # python -c, an interactive session: nothing to start again
    env = dict(os.environ, **{GUARD: "1"})
    argv = [str(target)] + sys.argv
    sys.stdout.flush()
    sys.stderr.flush()
    if os.name == "nt":
        # os.execv on Windows detaches: the caller would see the exit code of
        # a process that has not finished. Wait for the child instead.
        sys.exit(subprocess.call(argv, env=env))
    os.execve(str(target), argv, env)


def record(base=None):
    """Write this interpreter, as it was started, in .acaos/python-path (UTF-8,
    one line). The Windows ZIP's launcher runs it with the embedded Python
    (ZIP-2, B(a)): the path never goes through a command line."""
    file = Path(base or root()) / RECORD
    data = (os.path.abspath(sys.executable) + "\n").encode("utf-8")
    file.parent.mkdir(exist_ok=True)
    if not file.is_file() or file.read_bytes() != data:
        file.write_bytes(data)
    return file


if __name__ == "__main__":
    if sys.argv[1:] != ["record"]:
        sys.exit("usage: python lib/acaos/interpreter.py record")
    record()
