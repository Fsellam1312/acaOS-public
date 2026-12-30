"""A dependency waits for explicit acceptance of the prerequisite goal's result."""
import hashlib
import json
import re
from contextlib import ExitStack
from datetime import datetime
from . import goals, paths, store


def completion_path(root=None):
    return (root / "data" if root is not None else paths.DATA) / "goal-completions.json"


def safe(file):
    for p in (file, *file.parents):
        if p.is_symlink() or (hasattr(p, "is_junction") and p.is_junction()) or (p.exists() and p.is_file() and p.stat().st_nlink != 1):
            raise ValueError("linked completion owner")
    return file


def revision():
    file = safe(completion_path())
    return hashlib.sha256(file.read_bytes() if file.exists() else b"").hexdigest()


def load(root=None):
    file = safe(completion_path(root))
    if not file.exists():
        return {"schema": 1, "entries": {}, "history": []}
    if file.stat().st_size > 512000:
        raise ValueError("completion owner too large")
    doc = json.loads(file.read_text(encoding="utf-8"))
    if not isinstance(doc, dict) or doc.get("schema") != 1 or not isinstance(doc.get("entries"), dict) or not isinstance(doc.get("history"), list) or any(not isinstance(e, dict) for e in doc.get("history", [])):
        raise ValueError("invalid completion owner")
    for entry in doc["entries"].values():
        if not isinstance(entry, dict) or type(entry.get("completed")) is not bool or entry.get("confirmedByUser") is not True or not isinstance(entry.get("note"), str) or not entry["note"].strip() or not isinstance(entry.get("goalFingerprint"), str) or not re.fullmatch(r"[a-f0-9]{64}", entry["goalFingerprint"]) or not isinstance(entry.get("operationId"), str) or not re.fullmatch(r"[a-f0-9]{32}", entry["operationId"]):
            raise ValueError("invalid completion receipt")
    return doc


def graph(doc):
    nodes, parents = {}, {}
    for parent in doc.get("objectives") or []:
        if not isinstance(parent, dict) or not isinstance(parent.get("subgoals", []), list):
            raise ValueError("invalid objective tree")
        for node in [parent, *(parent.get("subgoals") or [])]:
            if not isinstance(node, dict):
                raise ValueError("invalid subgoal")
            oid = node.get("id")
            if not isinstance(oid, str) or oid in nodes:
                raise ValueError("invalid or duplicate objective id")
            nodes[oid] = node
            if node is not parent:
                parents[oid] = parent["id"]
    edges = {oid: [] for oid in nodes}
    relations = doc.get("relations") or []
    if not isinstance(relations, list):
        raise ValueError("invalid relations")
    seen = set()
    for r in relations:
        if not isinstance(r, dict) or r.get("from") not in nodes or r.get("to") not in nodes or r.get("type") not in goals.RELATION_TYPES:
            raise ValueError("unknown dependency target or relation")
        key = (r["from"], r["type"], r["to"])
        if key in seen or r["from"] == r["to"]:
            raise ValueError("duplicate or self relationship")
        seen.add(key)
        if r["type"] == "depends_on":
            edges[r["from"]].append(r["to"])
    # A leaf also inherits its ancestors' prerequisites.
    for child, parent in parents.items():
        edges[child] = list(dict.fromkeys(edges[child] + edges[parent]))
    active, visited = set(), set()
    def visit(oid):
        if oid in active:
            raise ValueError("dependency cycle")
        if oid in visited:
            return
        active.add(oid)
        for target in edges[oid]:
            visit(target)
        active.remove(oid)
        visited.add(oid)
    for oid in nodes:
        visit(oid)
    return nodes, parents, edges


def fingerprint(doc, oid):
    parent, child = goals.find(doc, oid)
    if parent is None:
        raise ValueError("unknown completion goal")
    node = child if child is not None else parent
    fields = {k: node.get(k) for k in ("id", "title", "family", "success_criteria", "description")}
    fields["identity"] = node.get("identity") or parent.get("identity")
    if child is not None:
        fields["parent"] = {k: parent.get(k) for k in ("id", "title", "success_criteria", "description")}
    return hashlib.sha256(json.dumps(fields, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def accepted(doc, oid, completions=None):
    entry = (completions if completions is not None else load())["entries"].get(oid)
    return isinstance(entry, dict) and entry.get("completed") is True and entry.get("confirmedByUser") is True and entry.get("goalFingerprint") == fingerprint(doc, oid)


def completed(oid):
    try:
        return accepted(goals.load()[1], oid)
    except (ValueError, OSError, KeyError, TypeError, AttributeError):
        return False


def blockers(oid, doc=None):
    try:
        doc = doc if doc is not None else goals.load()[1]
        nodes, parents, edges = graph(doc)
        if oid not in nodes:
            raise ValueError("unknown dependent goal")
        completions = load()
        waiting, visited = [], set()
        def walk(node):
            for target in edges[node]:
                if target in visited:
                    continue
                visited.add(target)
                if not accepted(doc, target, completions):
                    waiting.append({"objective": target, "title": nodes[target].get("title"), "reason": "result-not-confirmed"})
                walk(target)
        walk(oid)
        return waiting
    except (ValueError, OSError, KeyError, TypeError, AttributeError):
        return [{"objective": None, "title": None, "reason": "invalid-dependency-state"}]


def record(doc, completions, oid, completed, note, operation_id):
    if type(completed) is not bool or not isinstance(note, str) or not note.strip() or len(note) > 2000:
        raise ValueError("completion requires a boolean decision and a user note")
    entry = {"completed": completed, "confirmedByUser": True, "goalFingerprint": fingerprint(doc, oid),
             "note": note, "operationId": operation_id, "at": datetime.now().isoformat(timespec="seconds")}
    if not any(e.get("operationId") == operation_id and e.get("objective") == oid for e in completions["history"]):
        completions["history"].append({"objective": oid, **entry})
    completions["entries"][oid] = entry
    return entry


def set_completion(oid, completed, note, *, expected_revision, expected_goal_revision, user_confirmed=False):
    if user_confirmed is not True:
        raise ValueError("completion needs the user's explicit confirmation")
    import uuid
    with ExitStack() as locks:
        for file in sorted((safe(paths.OBJECTIVES), safe(completion_path())), key=str):
            locks.enter_context(store.lock(file))
        if revision() != expected_revision or goals.revision() != expected_goal_revision:
            raise store.ConcurrentEdit("goal or completion changed; review the decision again")
        doc = goals.load()[1]
        graph(doc)
        completions = load()
        entry = record(doc, completions, oid, completed, note, uuid.uuid4().hex)
        body = json.dumps(completions, ensure_ascii=False, indent=2) + "\n"
        if len(body.encode()) > 512000:
            raise ValueError("completion history is full")
        store.write_atomic(completion_path(), body)
        return {"objective": oid, **entry, "revision": revision()}
