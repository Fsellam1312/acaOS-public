"""Reading and writing of the shared structured files.

Two Claude Code sessions already wrote at the same time into this project
(observed on 2026-09-10 and 2026-09-11 on acaBrain). For the steering JSON
files, the problem is not theoretical: one session reads, the other writes,
the first saves and erases the work of the second without anyone seeing it.

Three guarantees here:

1. **Atomic writing.** We write into a temporary file of the same folder,
   then `os.replace`. A cut never leaves a truncated JSON.
2. **Anti-overwrite guard.** Every document carries a `_rev`. `save()` refuses
   when the file on disk changed since the `load()`, instead of overwriting.
3. **Critical-section lock.** `edit()` serializes the read-modify-write cycle
   across processes, so two scripts launched in parallel do not step on each
   other.
"""

import errno
import io
import json
import os
import time
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

LOCK_TIMEOUT_S = 30.0
LOCK_STALE_S = 120.0


class ConcurrentEdit(Exception):
    """The file changed between the read and the write."""


class LockTimeout(Exception):
    """Another process has held the lock for too long."""


def _stamp():
    return datetime.now().strftime("%Y-%m-%dT%H:%M:%S")


def load(path, default=None):
    """Read a JSON document. Returns `default` when the file does not exist.

    The `_rev` read is kept in the document: it is the one `save` compares.
    """
    path = Path(path)
    if not path.exists():
        doc = dict(default if default is not None else {})
        doc.setdefault("_rev", 0)
        return doc
    with io.open(path, encoding="utf-8") as handle:
        doc = json.load(handle)
    if isinstance(doc, dict):
        doc.setdefault("_rev", 0)
    return doc


def write_atomic(path, text):
    """Write text without ever leaving the file half-written."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp-{}".format(os.getpid()))
    with io.open(tmp, "w", encoding="utf-8", newline="\n") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(tmp, path)


def save(path, doc, expect_rev=None):
    """Write a JSON document, refusing to overwrite a concurrent write.

    `expect_rev` defaults to the `_rev` carried by the document, that is, the
    one that was read. Pass `expect_rev=-1` to force the write (initial
    creation, assumed migration).
    """
    path = Path(path)
    if expect_rev is None:
        expect_rev = doc.get("_rev", 0) if isinstance(doc, dict) else 0

    if expect_rev != -1 and path.exists():
        on_disk = load(path)
        current = on_disk.get("_rev", 0) if isinstance(on_disk, dict) else 0
        if current != expect_rev:
            raise ConcurrentEdit(
                "{} changed since the read (rev {} on disk, rev {} expected). "
                "Read the file again and replay the modification.".format(
                    path.name, current, expect_rev))

    if isinstance(doc, dict):
        doc["_rev"] = (expect_rev if expect_rev != -1 else doc.get("_rev", 0)) + 1
        doc["_updated"] = _stamp()
    write_atomic(path, json.dumps(doc, ensure_ascii=False, indent=2) + "\n")
    return doc


@contextmanager
def lock(path, timeout=LOCK_TIMEOUT_S):
    """Inter-process lock by file, placed next to the document."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    lock_path = path.with_name(path.name + ".lock")
    deadline = time.time() + timeout
    handle = None
    while True:
        try:
            handle = os.open(str(lock_path), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except OSError as exc:
            if exc.errno != errno.EEXIST:
                raise
            # A lock forgotten by a dead process must not block forever.
            try:
                age = time.time() - os.path.getmtime(lock_path)
                if age > LOCK_STALE_S:
                    os.unlink(lock_path)
                    continue
            except OSError:
                continue
            if time.time() > deadline:
                raise LockTimeout(
                    "lock {} held for more than {:.0f} s".format(lock_path.name, timeout))
            time.sleep(0.05)
    try:
        os.write(handle, str(os.getpid()).encode("ascii"))
        os.close(handle)
        handle = None
        yield
    finally:
        if handle is not None:
            os.close(handle)
        try:
            os.unlink(lock_path)
        except OSError:
            pass


@contextmanager
def edit(path, default=None):
    """Protected read-modify-write cycle.

        with store.edit(paths.TRACKING) as doc:
            doc["entries"].append(...)

    The document is read again under lock, handed to the caller, then written
    atomically at the end of the block. An exception inside the block cancels
    the write.
    """
    with lock(path):
        doc = load(path, default)
        yield doc
        save(path, doc)


def generated_header(source, script):
    """Mandatory banner at the top of every generated file.

    A generated file that does not say where it comes from becomes a competing
    source again at the first hand edit.
    """
    return (
        "<!-- GENERATED AUTOMATICALLY, DO NOT EDIT BY HAND.\n"
        "     Source: {}\n"
        "     Generator: {}\n"
        "     Last generation: {} -->\n".format(source, script, _stamp()))
