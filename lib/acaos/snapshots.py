"""Nothing is irreversible (foundations of 2026-09-27, D11, W4).

Whatever the agent, a routine or a session can be undone. Before one runs,
`take` records the state of every file of the install (both layers, see
lib/acaos/layers.py); `undo` brings the files back to that state.

Pure Python on purpose: git is not a prerequisite of acaOS, and a user who
downloaded the ZIP on Windows may not have it. Each file content is stored
once, named by its SHA-256, so a snapshot of an unchanged tree costs a
manifest and nothing else. A size and mtime cache spares rehashing files that
did not move.

  .acaos/snapshots/objects/<ab>/<sha>        file contents, stored once
  .acaos/snapshots/manifests/<id>.json       one snapshot: {path: sha}
  .acaos/snapshots/undone/<id>/...           files a session created, moved
                                             aside by an undo (never deleted)

An undo takes a snapshot first, so an undo can itself be undone. It restores
what the session changed or deleted, and moves aside what it created. The
automation journals (data/runs.json, data/notifications.jsonl) and what the
OS asked the user (data/asks.json) stay out: an undo rewinds the work, not
the record of what ran or was asked.
"""

import hashlib
import json
import os
import re
import shutil
import time
from datetime import datetime
from pathlib import Path

from . import layers, paths

STORE = Path(".acaos") / "snapshots"
KEPT_OUT = {"data/runs.json", "data/notifications.jsonl", "data/asks.json"}
ID = re.compile(r"^\d{8}-\d{6}-\d{3}$")
KEEP = 30
RACY_NS = 2_000_000_000  # a cache entry younger than this is never trusted


class SnapshotError(ValueError):
    """A snapshot operation refused before anything is written."""


def _store(root):
    return Path(root) / STORE


def _tracked(root):
    return [rel for rel in layers.files(root) if rel not in KEPT_OUT]


def _cache_path(root):
    return _store(root) / "cache.json"


def _load_cache(root):
    try:
        return json.loads(_cache_path(root).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _object(root, sha):
    return _store(root) / "objects" / sha[:2] / sha


def _hash_and_keep(root, rel, cache):
    """The sha of a file, storing its content once."""
    path = Path(root) / rel
    stat = path.stat()
    key = [stat.st_size, stat.st_mtime_ns]
    hit = cache.get(rel)
    # Racy entry (git's rule): a file written less than RACY_NS before its
    # entry was cached can change again without moving size or mtime, so
    # the entry only counts if the file was older than RACY_NS when cached.
    if (hit and len(hit) == 4 and hit[:2] == key and hit[3] - key[1] >= RACY_NS
            and _object(root, hit[2]).exists()):
        return hit[2]
    data = path.read_bytes()
    sha = hashlib.sha256(data).hexdigest()
    obj = _object(root, sha)
    if not obj.exists():
        obj.parent.mkdir(parents=True, exist_ok=True)
        tmp = obj.with_name(sha + ".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, obj)
    cache[rel] = key + [sha, time.time_ns()]
    return sha


def _state(root):
    cache = _load_cache(root)
    state = {rel: _hash_and_keep(root, rel, cache) for rel in _tracked(root)}
    _cache_path(root).parent.mkdir(parents=True, exist_ok=True)
    _cache_path(root).write_text(json.dumps(cache), encoding="utf-8")
    return state


def _new_id(root):
    base = datetime.now().strftime("%Y%m%d-%H%M%S")
    n = 0
    while (_store(root) / "manifests" / "{}-{:03d}.json".format(base, n)).exists():
        n += 1
    return "{}-{:03d}".format(base, n)


def take(label, source="session", root=None):
    """Record the state of the install. Returns the snapshot summary."""
    root = Path(root or paths.ROOT)
    sid = _new_id(root)
    doc = {"id": sid, "created": datetime.now().isoformat(timespec="seconds"),
           "label": str(label)[:120], "source": str(source)[:60], "files": _state(root)}
    manifest = _store(root) / "manifests" / (sid + ".json")
    manifest.parent.mkdir(parents=True, exist_ok=True)
    manifest.write_text(json.dumps(doc, indent=0), encoding="utf-8")
    prune(root=root)
    return _summary(doc)


def _summary(doc):
    return {k: doc[k] for k in ("id", "created", "label", "source")} | {
        "files": len(doc["files"])}


def _load(root, sid):
    if not ID.match(str(sid)):
        raise SnapshotError("not a snapshot id: {}".format(sid))
    file = _store(root) / "manifests" / (sid + ".json")
    if not file.exists():
        raise SnapshotError("no snapshot {}".format(sid))
    return json.loads(file.read_text(encoding="utf-8"))


def history(root=None, limit=None):
    """Snapshots, newest first."""
    root = Path(root or paths.ROOT)
    folder = _store(root) / "manifests"
    docs = [json.loads(f.read_text(encoding="utf-8"))
            for f in sorted(folder.glob("*.json"), reverse=True)] if folder.exists() else []
    return [_summary(d) for d in docs[:limit]]


def changes(sid, root=None):
    """What changed in the install since snapshot `sid`."""
    root = Path(root or paths.ROOT)
    then, now = _load(root, sid)["files"], _state(root)
    return {"modified": sorted(r for r in then if r in now and now[r] != then[r]),
            "deleted": sorted(r for r in then if r not in now),
            "created": sorted(r for r in now if r not in then)}


def last(root=None):
    """The most recent snapshot that is not an undo's own safety snapshot:
    the start of the last session or routine."""
    for doc in history(root):
        if doc["source"] != "undo":
            return doc
    return None


def undo(sid, root=None):
    """Bring the install back to snapshot `sid`. Takes a snapshot first (the
    undo can be undone), restores modified and deleted files, and moves the
    files created since into the store's undone/ folder."""
    root = Path(root or paths.ROOT)
    target = _load(root, sid)["files"]
    diff = changes(sid, root)
    if not any(diff.values()):
        return {"undone": sid, "restored": [], "moved_aside": [], "safety": None}
    safety = take("before undoing {}".format(sid), "undo", root)
    for rel in diff["modified"] + diff["deleted"]:
        dest = root / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(_object(root, target[rel]), dest)
    aside = _store(root) / "undone" / safety["id"]
    for rel in diff["created"]:
        dest = aside / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(root / rel), str(dest))
    return {"undone": sid, "restored": diff["modified"] + diff["deleted"],
            "moved_aside": diff["created"], "aside": (aside.relative_to(root).as_posix()
                                                      if diff["created"] else None),
            "safety": safety["id"]}


def prune(keep=KEEP, root=None):
    """Keep the `keep` newest snapshots and the contents they reference."""
    root = Path(root or paths.ROOT)
    folder = _store(root) / "manifests"
    manifests = sorted(folder.glob("*.json"), reverse=True) if folder.exists() else []
    for old in manifests[keep:]:
        old.unlink()
    alive = set()
    for kept in manifests[:keep]:
        alive.update(json.loads(kept.read_text(encoding="utf-8"))["files"].values())
    objects = _store(root) / "objects"
    removed = 0
    if objects.exists():
        for obj in objects.glob("*/*"):
            if obj.name not in alive:
                obj.unlink()
                removed += 1
    return removed
