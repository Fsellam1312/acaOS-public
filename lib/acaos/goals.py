"""Reading and rewriting config/objectives.yaml, its header kept.

The file's leading comment block documents its schema: every writer keeps it
as it is and rewrites only the body. hello-baby writes the whole tree at
onboarding; scripts/autonomy.py changes one goal's settings afterwards.
"""

import hashlib
import re
from pathlib import Path

import yaml

from . import packs, paths, store
from .owner_registry import OwnerRegistry

RELATION_TYPES = ("depends_on", "contributes_to")
STAGE_ID = re.compile(r"^[a-z][a-z0-9-]{0,63}$")
EVENT_ID = re.compile(r"^[a-z][a-z0-9-]{0,63}$")


# Port de E (J04b, 1.9 b) : le proprietaire du plan, sa revision, un changement confirme.
def owner(writer=None):
    return Path(OwnerRegistry(paths.ROOT).resolve("goal.catalog", writer=writer)["path"])


def revision():
    file=owner()
    return hashlib.sha256(file.read_bytes() if file.exists() else b"").hexdigest()


def update_plan(oid, *, expected_revision, user_confirmed=False, availability=None, priority=None):
    """Change only a confirmed planning decision in its authoritative owner."""
    if user_confirmed is not True:
        raise ValueError("planning changes require the user's confirmation")
    if availability is not None and availability not in ("active", "deferred"):
        raise ValueError("availability must be active or deferred")
    if priority is not None and (type(priority) is not int or priority < 1):
        raise ValueError("priority must be a positive integer")
    if availability is None and priority is None:
        raise ValueError("no planning change supplied")
    with store.lock(owner("goals")):
        if expected_revision != revision():
            raise store.ConcurrentEdit("objectives changed; read them again before applying the decision")
        head, doc = load()
        parent, child = find(doc, oid)
        if parent is None:
            raise ValueError("unknown objective " + str(oid))
        node = child if child is not None else parent
        if availability is not None:
            node["availability"] = availability
        if priority is not None:
            node["priority"] = priority
        save(head, doc)
        return {"objective": oid, "availability": node.get("availability", "active"),
                "priority": node.get("priority"), "revision": revision()}


def header(text):
    """The leading comment block of a YAML file (its schema documentation)."""
    lines = []
    for line in text.splitlines():
        if line.startswith("#") or (lines and not line.strip()):
            lines.append(line)
        else:
            break
    while lines and not lines[-1].strip():
        lines.pop()
    return lines


def dump(head, doc):
    body = yaml.safe_dump(doc, sort_keys=False, allow_unicode=True,
                          default_flow_style=False, width=78)
    return ("\n".join(head) + "\n\n" if head else "") + body


def load():
    """(header lines, document) of config/objectives.yaml."""
    text = paths.OBJECTIVES.read_text(encoding="utf-8") if paths.OBJECTIVES.exists() else ""
    return header(text), (yaml.safe_load(text) or {}) if text else {}


def save(head, doc):
    store.write_atomic(paths.OBJECTIVES, dump(head, doc))


def find(doc, oid):
    """(goal, sub-goal) for an id of the tree; sub-goal is None for a goal.
    (None, None) when nothing carries that id."""
    for goal in doc.get("objectives") or []:
        if not isinstance(goal, dict):
            continue
        if goal.get("id") == oid:
            return goal, None
        for sub in goal.get("subgoals") or []:
            if isinstance(sub, dict) and sub.get("id") == oid:
                return goal, sub
    return None, None


# Port de E (J04b, 1.9 b) : ce qui rend le plan invalide (ferme si invalide).
def _nodes(doc):
    found = {}
    for goal in doc.get("objectives") or []:
        if not isinstance(goal, dict):
            continue
        if goal.get("id"):
            found[str(goal["id"])] = goal
        for sub in goal.get("subgoals") or []:
            if isinstance(sub, dict) and sub.get("id"):
                found[str(sub["id"])] = sub
    return found


def _relation_issues(relations, nodes, issues):
    """Relations de context_issues (E) ; rend les dependances depends_on."""
    seen = set()
    dependencies = {}
    for index, relation in enumerate(relations, 1):
        where = "relation {}".format(index)
        if not isinstance(relation, dict):
            issues.append((where, "must be a mapping"))
            continue
        source = str(relation.get("from") or "").strip()
        target = str(relation.get("to") or "").strip()
        kind = relation.get("type")
        if source not in nodes:
            issues.append((where, "unknown source objective {!r}".format(source)))
        if target not in nodes:
            issues.append((where, "unknown target objective {!r}".format(target)))
        if kind not in RELATION_TYPES:
            issues.append((where, "unknown type {!r}; expected {}".format(
                kind, ", ".join(RELATION_TYPES))))
        if source and source == target:
            issues.append((where, "an objective cannot be related to itself"))
        key = (source, kind, target)
        if key in seen:
            issues.append((where, "duplicate relationship"))
        seen.add(key)
        if kind == "depends_on" and source in nodes and target in nodes:
            dependencies.setdefault(source, []).append(target)
    return dependencies


def _proposal_issues(transition_where, proposal, nodes, issues):
    """Proposition create_goal d une transition, pour context_issues (E) ; continue devient return."""
    if proposal is not None:
        if not isinstance(proposal, dict) or proposal.get("type") != "create_goal":
            issues.append((transition_where, "proposal type must be create_goal"))
            return
        proposed_goal = proposal.get("goal")
        if not isinstance(proposed_goal, dict):
            issues.append((transition_where, "proposal goal must be a mapping"))
            return
        proposed_id = str(proposed_goal.get("id") or "")
        if not STAGE_ID.fullmatch(proposed_id):
            issues.append((transition_where, "proposal goal id must be a lowercase slug"))
        elif proposed_id in nodes:
            issues.append((transition_where, "proposal goal id already exists"))
        if not str(proposed_goal.get("title") or "").strip():
            issues.append((transition_where, "proposal goal title is required"))
        if packs.family(proposed_goal.get("family")) is None:
            issues.append((transition_where, "proposal goal family is unknown"))


def _lifecycle_issues(oid, lifecycle, nodes, issues):
    """Cycle de vie d un objectif, pour context_issues (E) ; continue devient return."""
    where = "{} / lifecycle".format(oid)
    if not isinstance(lifecycle, dict):
        issues.append((where, "must be a mapping"))
        return
    stages = lifecycle.get("stages")
    if not isinstance(stages, list) or not stages:
        issues.append((where, "stages must be a non-empty list"))
        return
    stage_ids = set()
    for index, stage in enumerate(stages, 1):
        stage_where = "{} / stage {}".format(where, index)
        if not isinstance(stage, dict):
            issues.append((stage_where, "must be a mapping"))
            continue
        stage_id = str(stage.get("id") or "")
        if not STAGE_ID.fullmatch(stage_id):
            issues.append((stage_where, "id must be a lowercase slug"))
        elif stage_id in stage_ids:
            issues.append((stage_where, "duplicate stage id {!r}".format(stage_id)))
        stage_ids.add(stage_id)
        if not str(stage.get("label") or "").strip():
            issues.append((stage_where, "label is required"))
    initial = lifecycle.get("initial_stage")
    if initial not in stage_ids:
        issues.append((where, "initial_stage must name a declared stage"))

    transitions = lifecycle.get("transitions") or []
    if not isinstance(transitions, list):
        issues.append((where, "transitions must be a list"))
        return
    transition_keys = set()
    for index, transition in enumerate(transitions, 1):
        transition_where = "{} / transition {}".format(where, index)
        if not isinstance(transition, dict):
            issues.append((transition_where, "must be a mapping"))
            continue
        source = transition.get("from")
        target = transition.get("to")
        event = str(transition.get("event") or "")
        if source not in stage_ids or target not in stage_ids:
            issues.append((transition_where, "from and to must name declared stages"))
        if source == target:
            issues.append((transition_where, "from and to must be different stages"))
        if not EVENT_ID.fullmatch(event):
            issues.append((transition_where, "event must be a lowercase slug"))
        key = (source, event)
        if key in transition_keys:
            issues.append((transition_where, "duplicate transition for stage and event"))
        transition_keys.add(key)
        _proposal_issues(transition_where, transition.get("proposal"), nodes, issues)


def context_issues(doc):
    issues = []
    nodes = _nodes(doc)
    relations = doc.get("relations") or []
    if not isinstance(relations, list):
        issues.append(("relations", "must be a list"))
        relations = []

    dependencies = _relation_issues(relations, nodes, issues)

    visited, active = set(), set()

    def visit(node):
        if node in active:
            issues.append((node, "dependency relationships contain a cycle"))
            return
        if node in visited:
            return
        active.add(node)
        for dependency in dependencies.get(node, []):
            visit(dependency)
        active.remove(node)
        visited.add(node)

    for node in dependencies:
        visit(node)

    for oid, objective in nodes.items():
        if objective.get("availability", "active") not in ("active", "deferred"):
            issues.append((oid, "availability must be active or deferred"))
        # Q-J04e-1 (J04f): a warning, never a block; loops.due() sorts such a
        # goal after those with an integer priority, in file order.
        priority = objective.get("priority")
        if priority is not None and type(priority) is not int:
            issues.append((oid, "warning: priority should be a positive integer, got {!r}; the goal "
                                "still runs, after those with a priority".format(priority)))
        # Q-J04f-1 (J04g): an integer below 1 is warned too; the sort in
        # loops.due() does not change (the smallest first).
        elif type(priority) is int and priority < 1:
            issues.append((oid, "warning: priority should be a positive integer, got {}; the goal "
                                "still runs, in the same order as before".format(priority)))
        routine = objective.get("routine")
        if routine is not None and not isinstance(routine, bool):
            if not isinstance(routine, dict) or not isinstance(routine.get("enabled"), bool):
                issues.append(("{} / routine".format(oid),
                               "must be false or a mapping with enabled: true|false"))
        lifecycle = objective.get("lifecycle")
        if lifecycle is None:
            continue
        _lifecycle_issues(oid, lifecycle, nodes, issues)
    from . import dependencies
    try:
        dependencies.graph(doc)
    except (ValueError, TypeError, AttributeError) as err:
        issues.append(("dependencies", str(err)))
    return issues
