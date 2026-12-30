"""The goal loop, the same for every goal: prepare, act, feed back, learn.

Every leaf of the goal tree of config/objectives.yaml that carries a
`family` (one of the four verbs: hunt, train, build, grow) runs a loop. A
leaf is an objective without sub-goals, or each of its sub-goals. A routine prepares its next cases (a workout, a menu, a lead, a
milestone, an invoice...), the user acts and fills the case's feedback, the
next run reads that feedback, turns repeated corrections into rules, and
prepares what comes next accordingly. This module owns the HOW (where cases
live, the feedback form, when a correction becomes a rule, the stats); the
routine's reasoning owns the WHAT (config/prompts/loop-batch.md and the
family skills in .claude/skills/<family>/).

The family only seeds a loop. What a loop prepares, how often and what it
asks back is its own specification, written for its user and rewritten as the
feedback teaches (.claude/rules/goal-loop.md): the end is fixed, the means are
not.

Layout, one folder per leaf (a sub-goal nests under its objective:
data/<identity>/<objective-id>/<sub-goal-id>/, same files):
  data/<identity>/<objective-id>/loop.yaml                        its specification
  data/<identity>/<objective-id>/cases/<date>-<slug>/CASE.md      the case
  data/<identity>/<objective-id>/cases/<date>-<slug>/case.json    its state (scripts)
  data/<identity>/<objective-id>/cases/<date>-<slug>/feedback.md  the user's answers
  data/<identity>/<objective-id>/learning.json                    observations, rules

An objective stays out of the generic loop when `routine: false` (tracked by
hand: medical goals, relationships, money) or when its `pack` runs its own
routine.
"""

import re
from datetime import date, datetime, timedelta

from . import autonomy, dependencies, goals, packs, paths, store, templates

# The seed of each family: what a new loop prepares, how often and what it
# asks back, until its own loop.yaml says otherwise. The questions are the
# feedback form: the routine reads the answers, never guesses them.
FAMILIES = {
    "train": {
        "case": "session",
        "cadence_days": 7,
        "batch": {1: 2, 2: 3, 3: 3, 4: 4, 5: 5},
        "feedback": [
            ("done", "Did you do it? (yes / partial / no)"),
            ("adjust", "Next time: lighter or harder? (-2 much lighter ... +2 much harder)"),
            ("mood", "Mood after? (1 to 5)"),
            ("measure", "A measure to note? (weight, time, score...)"),
            ("remarks", "Anything else? What to always or never do again?"),
        ],
    },
    "hunt": {
        "case": "lead",
        "cadence_days": 3,
        "batch": {1: 2, 2: 3, 3: 5, 4: 7, 5: 10},
        "feedback": [
            ("done", "Did you send it / make contact? (yes / no)"),
            ("sent", "What you actually sent, if you changed it (paste it)"),
            ("answer", "Any answer? (none / positive / negative)"),
            ("fit", "Good fit after contact? (1 to 5)"),
            ("remarks", "Anything else? What to always or never do again?"),
        ],
    },
    "build": {
        "case": "milestone",
        "cadence_days": 7,
        "batch": {1: 1, 2: 1, 3: 2, 4: 3, 5: 3},
        "feedback": [
            ("done", "Done? (yes / partial / no)"),
            ("time", "Time it really took, compared with the plan?"),
            ("blocker", "What blocked you, if anything?"),
            ("confidence", "Confidence in the next step? (1 to 5)"),
            ("remarks", "Anything else? What to always or never do again?"),
        ],
    },
    "grow": {
        "case": "action",
        "cadence_days": 7,
        "batch": {1: 2, 2: 3, 3: 3, 4: 4, 5: 5},
        "feedback": [
            ("done", "Done on time? (yes / late / no)"),
            ("measure", "The indicator now? (sales, followers, revenue...)"),
            ("fix", "Anything to correct in what was prepared?"),
            ("remarks", "Anything else? What to always or never do again?"),
        ],
    },
}
assert set(FAMILIES) == set(packs.FAMILIES)

# The promotion rule (decisions of 2026-09-21): a remark that says "never" or
# "always" becomes a rule right away; otherwise the same correction on three
# different cases.
CORRECTION_THRESHOLD = 3
EXPLICIT_WORDS = re.compile(r"\b(never|always|jamais|toujours)\b", re.I)
SENSES = ("correction", "positive")
# How the cockpit lays a loop out (desktop/): its own spec says it, written
# at onboarding and rewritten when the feedback asks for another view. The
# app stays one generic shell; what varies per user is this data.
#   layout  list   the latest cases, one under the other
#           board  columns by state: to answer, answered, learned from
#   chart   a feedback key whose numbers are drawn as a curve (weight,
#           minutes, leads...), or none
LAYOUTS = ("list", "board")
DEFAULT_DIFFICULTY = 3


class LoopError(ValueError):
    """A loop operation refused before anything is written."""


# ------------------------------------------------------------------ objectives

def _yaml(path, default):
    import yaml
    if not path.exists():
        return default
    return yaml.safe_load(path.read_text(encoding="utf-8")) or default


# P2-208 (J04e): a goals file YAML cannot parse, or that is not a mapping,
# is a refused plan (LoopError), never a raw traceback.
UNREADABLE = "unreadable goals file"


def _plan_doc():
    import yaml
    try:
        doc = _yaml(paths.OBJECTIVES, {})
    except (yaml.YAMLError, UnicodeDecodeError):
        doc = None
    if not isinstance(doc, dict):
        raise LoopError("invalid plan in config/objectives.yaml: " + UNREADABLE)
    return doc


def difficulty():
    value = _yaml(paths.PREFERENCES, {}).get("difficulty", DEFAULT_DIFFICULTY)
    return value if value in (1, 2, 3, 4, 5) else DEFAULT_DIFFICULTY


def _pack_routine(name):
    """The routine a pack runs itself (`routine:` in its pack.yaml), or None."""
    folder = paths.skill_dir(name)
    data = _yaml(folder / "pack.yaml", {})
    return data.get("routine")


def leaves():
    """Every leaf of the goal tree, looping or not: an objective without
    sub-goals, or each of its sub-goals. A sub-goal inherits its objective's
    identity, pack, `routine: false`, autonomy and `sensitive`, and names it
    in `parent`. The family
    is its current name (a retired one is read as its successor), or None."""
    found = []
    for o in _plan_doc().get("objectives") or []:
        if not isinstance(o, dict):
            continue
        subgoals = [s for s in o.get("subgoals") or [] if isinstance(s, dict)]
        if not subgoals:
            found.append(dict(o, family=packs.family(o.get("family"))))
            continue
        for s in subgoals:
            leaf = dict(s, identity=o.get("identity"), parent=o.get("id"),
                        parent_title=o.get("title"),
                        family=packs.family(s.get("family")))
            leaf.setdefault("pack", o.get("pack"))
            leaf.setdefault("priority", o.get("priority"))
            if o.get("availability", "active") != "active":
                leaf["availability"] = o.get("availability")
            if o.get("routine") is False:
                leaf["routine"] = False
            # Autonomy is set per goal (lib/acaos/autonomy.py): its sub-goals follow.
            for key in ("autonomy", "sensitive"):
                if key in o:
                    leaf[key] = o[key]
            found.append(leaf)
    return found


def objectives():
    """Every leaf running on the generic loop, with its family."""
    found = []
    for o in leaves():
        if o["family"] is None or o.get("routine") is False:
            continue
        if o.get("pack") and _pack_routine(o["pack"]):
            continue
        found.append(o)
    return found


def objective(oid):
    for o in objectives():
        if o.get("id") == oid:
            return o
    raise LoopError("no loop for objective {} (a family, and no routine: false)".format(oid))


# Port de E (J04b, 1.9 b) : la routine tourne seulement si elle est active, sans attente ni resultat accepte.
def routine_enabled(o):
    if o.get("availability", "active") != "active":
        return False
    if dependencies.blockers(o["id"]):
        return False
    if dependencies.completed(o["id"]):
        return False
    setting = o.get("routine")
    if setting is None:
        return False
    if isinstance(setting, bool):
        return setting
    return isinstance(setting, dict) and setting.get("enabled") is True


def scheduled_objectives():
    return [o for o in objectives() if routine_enabled(o)]


RETIRED_FAMILY_LINE = re.compile(
    r"(?m)^(?P<head>[ \t]*(?:-[ \t]*)?family:[ \t]*[\"']?)(?P<name>practice|run)\b")


def migrate_families(dry_run=False):
    """Rewrite the retired family names (practice, run) as train and grow in
    config/objectives.yaml and in every pack.yaml, line by line: comments,
    order and line endings stay as they are. Returns the files changed."""
    files = [paths.OBJECTIVES]
    for base in (paths.SKILLS, paths.CATALOG):
        if base.exists():
            files += sorted(base.glob("*/pack.yaml"))
    changed = []
    for file in files:
        if not file.exists():
            continue
        raw = file.read_bytes().decode("utf-8")
        new, count = RETIRED_FAMILY_LINE.subn(
            lambda m: m.group("head") + packs.RETIRED_FAMILIES[m.group("name")], raw)
        if count:
            changed.append({"file": paths.rel(file), "lines": count})
            if not dry_run:
                store.write_atomic(file, new)
    return changed


def loop_dir(o):
    base = paths.DATA / str(o.get("identity") or "common")
    if o.get("parent"):
        base = base / str(o["parent"])
    return base / str(o["id"])


# ------------------------------------------------------------------ cases

def _slug(text):
    import unicodedata
    ascii_text = unicodedata.normalize("NFKD", str(text)).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")[:50] or "case"


KEY = re.compile(r"^[a-z][a-z0-9_]*$")


def _spec_path(o):
    return loop_dir(o) / "loop.yaml"


def spec(o):
    """The loop's specification: its loop.yaml over its family's seed."""
    seed = FAMILIES[o["family"]]
    own = _yaml(_spec_path(o), {})
    batch = own.get("batch", seed["batch"])
    if isinstance(batch, dict):
        # A sensitive goal runs at a capped difficulty (lib/acaos/autonomy.py).
        level = autonomy.effective_difficulty(o, difficulty())
        batch = batch.get(level, seed["batch"][level])
    elif o.get("sensitive") is True:
        batch = min(int(batch), seed["batch"][autonomy.SENSITIVE_DIFFICULTY])
    return {
        "deliverables": [str(d) for d in own.get("deliverables") or []]
                        or ["one {} serving the objective".format(seed["case"])],
        "cadence_days": int(own.get("cadence_days", seed["cadence_days"])),
        "batch": int(batch),
        "feedback": [{"key": str(f["key"]), "ask": str(f["ask"])}
                     for f in own.get("feedback") or []]
                    or [{"key": k, "ask": q} for k, q in seed["feedback"]],
        "notes": str(own.get("notes", "")),
        "view": _view(own.get("view"), o.get("family")),
        "written": _spec_path(o).exists(),
    }


def _view(raw, family=None):
    raw = raw if isinstance(raw, dict) else {}
    layout = raw.get("layout") if raw.get("layout") in LAYOUTS else LAYOUTS[0]
    screens = [s for s in raw.get("screens") or [] if s in templates.ALL_SCREENS]
    target = raw.get("target")
    return {"layout": layout, "chart": str(raw["chart"]) if raw.get("chart") else None,
            # The screens the cockpit draws for this loop (lib/acaos/templates.py):
            # its own choice, else its verb's defaults.
            "screens": screens or templates.default_screens(family),
            "target": target if isinstance(target, (int, float)) else None}


def write_spec(oid, new, reason):
    """Write or rewrite a loop's specification, and log why.

    Validated before writing: at least one deliverable, a cadence of at least
    one day, feedback keys in snake_case and unique.
    """
    import yaml
    o = objective(oid)
    deliverables = [str(d).strip() for d in new.get("deliverables") or [] if str(d).strip()]
    if not deliverables:
        raise LoopError("a loop prepares at least one deliverable")
    cadence = int(new.get("cadence_days", FAMILIES[o["family"]]["cadence_days"]))
    if cadence < 1:
        raise LoopError("cadence_days must be at least 1")
    feedback = new.get("feedback") or [{"key": k, "ask": q}
                                       for k, q in FAMILIES[o["family"]]["feedback"]]
    keys = [str(f.get("key", "")) for f in feedback]
    if any(not KEY.match(k) for k in keys) or len(set(keys)) != len(keys):
        raise LoopError("feedback keys must be unique snake_case words: " + ", ".join(keys))
    doc = {"objective": oid, "family": o["family"], "deliverables": deliverables,
           "cadence_days": cadence}
    if new.get("batch") is not None:
        doc["batch"] = int(new["batch"])
    doc["feedback"] = [{"key": str(f["key"]), "ask": str(f.get("ask", f["key"]))}
                       for f in feedback]
    if new.get("notes"):
        doc["notes"] = str(new["notes"])
    view = new.get("view") or {}
    if view:
        if not isinstance(view, dict) or view.get("layout", LAYOUTS[0]) not in LAYOUTS:
            raise LoopError("view.layout must be one of " + ", ".join(LAYOUTS))
        if view.get("chart") and view["chart"] not in keys:
            raise LoopError("view.chart must be one of the feedback keys: " + ", ".join(keys))
        if view.get("screens") is not None:
            try:
                view["screens"] = templates.check_screens(list(view["screens"]))
            except (templates.TemplateError, TypeError) as exc:
                raise LoopError(str(exc))
        if view.get("target") is not None and not isinstance(view["target"], (int, float)):
            raise LoopError("view.target must be a number")
        doc["view"] = {k: view[k] for k in ("layout", "chart", "screens", "target")
                       if view.get(k) is not None and view.get(k) != []}
    header = ("# The loop of objective {} ({}), written for its user and rewritten\n"
              "# as the feedback teaches (.claude/rules/goal-loop.md). History of\n"
              "# the changes: learning.json, key changes.\n".format(oid, o["family"]))
    store.write_atomic(_spec_path(o), header + yaml.safe_dump(
        doc, sort_keys=False, allow_unicode=True, width=78))
    log = learning(o)
    log.setdefault("changes", []).append({"date": date.today().isoformat(),
                                          "reason": str(reason)})
    store.save(_learning_path(o), log)
    return spec(o)


def feedback_template(questions, title):
    lines = ["# Feedback: {}".format(title), "",
             "Answer after the `>` of each question, leave the rest empty. "
             "The OS reads it at its next run and adapts.", ""]
    for q in questions:
        lines += ["## {}".format(q["key"]), q["ask"], "> ", ""]
    return "\n".join(lines)


def _form_keys(folder):
    file = folder / "feedback.md"
    if not file.exists():
        return []
    return [line[3:].strip() for line in file.read_text(encoding="utf-8").splitlines()
            if line.startswith("## ")]


def read_form(folder):
    """The case's form as its user sees it: [{key, ask, answer}], in order.

    What the cockpit shows (desktop/, `scripts/loops.py cockpit`): the
    questions come from the case's own feedback.md, never from the current
    spec, so a spec rewritten since then does not change an older form.
    """
    file = folder / "feedback.md"
    if not file.exists():
        return []
    form, answers = [], read_feedback(folder)
    for line in file.read_text(encoding="utf-8").replace("\r\n", "\n").split("\n"):
        if line.startswith("## "):
            form.append({"key": line[3:].strip(), "ask": [], "answer": ""})
        elif form and line.strip() and not line.startswith(">"):
            form[-1]["ask"].append(line.strip())
    for item in form:
        item["ask"] = " ".join(item["ask"]) or item["key"]
        item["answer"] = answers.get(item["key"], "")
    return form


def read_feedback(folder):
    """The answers of a feedback.md: {key: text}, empty answers left out."""
    file = folder / "feedback.md"
    if not file.exists():
        return {}
    answers, key = {}, None
    for line in file.read_text(encoding="utf-8").replace("\r\n", "\n").split("\n"):
        if line.startswith("## "):
            key = line[3:].strip()
        elif key and line.startswith(">"):
            text = line[1:].strip()
            if text:
                answers[key] = (answers[key] + "\n" + text) if key in answers else text
    return answers


def write_answers(case_id, answers):
    """Write answers (given in chat or in the cockpit) into the case's feedback.md.

    A multi-line answer takes one `>` line per line, the form read_feedback
    joins back. A case already read by a learning pass is handed back to the
    next one: the user changed what it says.
    """
    folder, state = find_case(case_id)
    known = _form_keys(folder)
    unknown = sorted(set(answers) - set(known))
    if unknown:
        raise LoopError("unknown feedback field(s) {}: expected {}".format(
            ", ".join(unknown), ", ".join(known)))
    text = (folder / "feedback.md").read_text(encoding="utf-8").replace("\r\n", "\n")
    lines, out, key, written = text.split("\n"), [], None, set()
    for line in lines:
        if line.startswith("## "):
            key = line[3:].strip()
        if key in answers and line.startswith(">"):
            if key in written:
                continue
            written.add(key)
            value = str(answers[key]).replace("\r\n", "\n").strip()
            out += ["> " + part.strip() for part in value.split("\n") if part.strip()] or ["> "]
            continue
        out.append(line)
    store.write_atomic(folder / "feedback.md", "\n".join(out))
    o = objective(state["objective"])
    doc = learning(o)
    if case_id in doc.get("processed", []):
        doc["processed"].remove(case_id)
        store.save(_learning_path(o), doc)
    return read_feedback(folder)


def new_case(oid, title, body, day=None, kind=None, data=None):
    """Prepare a case. `kind` and `data` make it a structured deliverable the
    cockpit knows how to draw (lib/acaos/templates.py); validated before
    anything is written."""
    o = objective(oid)
    if o.get("availability", "active") != "active":
        raise LoopError("objective {} is deferred; resume it explicitly before creating a result".format(oid))
    if dependencies.blockers(oid):
        raise LoopError("objective {} is waiting for confirmed prerequisite results".format(oid))
    if dependencies.completed(oid):
        raise LoopError("objective {} has an accepted result; reopen it explicitly before preparing another case".format(oid))
    family = o["family"]
    kind = kind or FAMILIES[family]["case"]
    if kind not in templates.KINDS:
        kind = "document"
    if data is not None:
        try:
            data = templates.validate(kind, data)
        except templates.TemplateError as exc:
            raise LoopError(str(exc))
    day = day or date.today().isoformat()
    base = loop_dir(o) / "cases"
    name, n = "{}-{}".format(day, _slug(title)), 2
    while (base / name).exists():
        name, n = "{}-{}-{}".format(day, _slug(title), n), n + 1
    folder = base / name
    folder.mkdir(parents=True)
    text = str(body).strip()
    # 2026-11-29: the night routine also put the title atop its body, and
    # CASE.md showed it twice. The title is written once, here.
    first, _, rest = text.partition("\n")
    if first.strip() == "# {}".format(title).strip():
        text = rest.strip()
    store.write_atomic(folder / "CASE.md", "# {}\n\n{}\n".format(title, text))
    store.write_atomic(folder / "feedback.md", feedback_template(spec(o)["feedback"], title))
    state = {"id": name, "objective": oid, "identity": o.get("identity"),
             "family": family, "kind": kind, "title": title,
             "created": day, "status": "ready"}
    if data:
        state["data"] = data
    store.save(folder / "case.json", state, expect_rev=-1)
    return folder, state


def update_case(case_id, patch):
    """Move a structured case on: a lead to its next stage, a milestone to
    done, an action to its result. The patch merges into the case's data and
    the whole is validated again; a lead records the day it last moved."""
    folder, state = find_case(case_id)
    kind = state.get("kind")
    if kind not in templates.KINDS or kind == "document":
        raise LoopError("case {} carries no structured data".format(case_id))
    merged = dict(state.get("data") or {}, **(patch or {}))
    if kind == "lead":
        merged["updated"] = date.today().isoformat()
    try:
        state["data"] = templates.validate(kind, merged)
    except templates.TemplateError as exc:
        raise LoopError(str(exc))
    store.save(folder / "case.json", state)
    return state


def _case_folders(o):
    base = loop_dir(o) / "cases"
    if not base.exists():
        return []
    return sorted(p for p in base.iterdir() if (p / "case.json").exists())


CASE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9-]{0,119}$")


def find_case(case_id):
    # The id becomes a folder name: never a path (the cockpit checks the same
    # shape, desktop/main.js CASE_ID; this protects the command line too).
    if not CASE_ID.match(str(case_id)):
        raise LoopError("invalid case id: " + str(case_id)[:60])
    for o in objectives():
        folder = loop_dir(o) / "cases" / case_id
        if (folder / "case.json").exists():
            return folder, store.load(folder / "case.json")
    raise LoopError("unknown case: " + case_id)


# ------------------------------------------------------------------ learning

def _learning_path(o):
    return loop_dir(o) / "learning.json"


def learning(o):
    return store.load(_learning_path(o),
                      {"processed": [], "observations": [], "rules": []})


def pending(o):
    """Cases whose feedback is filled and not yet read by a learning pass."""
    processed = set(learning(o).get("processed", []))
    found = []
    for folder in _case_folders(o):
        answers = read_feedback(folder)
        if answers and folder.name not in processed:
            found.append({"case": folder.name, "folder": paths.rel(folder),
                          "answers": answers,
                          "explicit": bool(EXPLICIT_WORDS.search(answers.get("remarks", "")))})
    return found


def observe(oid, case_id, theme, sense, explicit=False, note=""):
    """Record what a feedback taught. Says when the theme is ripe for a rule."""
    if sense not in SENSES:
        raise LoopError("sense must be one of " + ", ".join(SENSES))
    o = objective(oid)
    doc = learning(o)
    doc["observations"].append({"case": case_id, "theme": theme, "sense": sense,
                                "explicit": bool(explicit), "note": note,
                                "date": date.today().isoformat()})
    store.save(_learning_path(o), doc)
    return {"theme": theme, "ripe": ripe(doc, theme)}


def ripe(doc, theme):
    corrections = [x for x in doc.get("observations", [])
                   if x["theme"] == theme and x["sense"] == "correction"]
    return (any(x["explicit"] for x in corrections)
            or len({x["case"] for x in corrections}) >= CORRECTION_THRESHOLD)


def mark_processed(oid, case_id):
    o = objective(oid)
    doc = learning(o)
    if case_id not in doc["processed"]:
        doc["processed"].append(case_id)
    folder = loop_dir(o) / "cases" / case_id
    if (folder / "case.json").exists():
        state = store.load(folder / "case.json")
        done = str(read_feedback(folder).get("done", "")).strip().lower()
        state["status"] = {"yes": "done", "partial": "partial", "no": "skipped",
                           "late": "late"}.get(done.split()[0] if done else "", "done")
        store.save(folder / "case.json", state)
    store.save(_learning_path(o), doc)


def promote(oid, theme, rule):
    """Turn a ripe theme into an active rule. Refused while it is not ripe."""
    o = objective(oid)
    doc = learning(o)
    if not ripe(doc, theme):
        raise LoopError("theme {} is not ripe: an explicit never/always, or {} "
                        "corrections on different cases".format(theme, CORRECTION_THRESHOLD))
    doc["rules"] = [r for r in doc["rules"] if r["theme"] != theme]
    doc["rules"].append({"theme": theme, "rule": rule, "since": date.today().isoformat()})
    store.save(_learning_path(o), doc)
    return doc["rules"]


# ------------------------------------------------------------------ state

def status(o, today=None):
    today = today or date.today()
    loop = spec(o)
    folders = _case_folders(o)
    last = None
    if folders:
        last = max(store.load(f / "case.json").get("created", "") for f in folders) or None
    due = last is None or (
        datetime.strptime(last, "%Y-%m-%d").date()
        + timedelta(days=loop["cadence_days"]) <= today)
    blocked = dependencies.blockers(o["id"])
    completed = dependencies.completed(o["id"])
    due = due and o.get("availability", "active") == "active" and not blocked and not completed
    return {"objective": o["id"], "identity": o.get("identity"), "title": o.get("title"),
            "parent": o.get("parent"), "parent_title": o.get("parent_title"),
            "family": o["family"], "pack": o.get("pack"),
            "availability": o.get("availability", "active"), "priority": o.get("priority"),
            "blocked_by": blocked,
            "result_accepted": completed,
            "cadence_days": loop["cadence_days"], "batch": loop["batch"],
            "routine_enabled": routine_enabled(o),
            "deliverables": loop["deliverables"], "spec_written": loop["written"],
            "cases": len(folders), "last_case": last, "due": due,
            "pending_feedback": len(pending(o)),
            "rules": len(learning(o).get("rules", [])),
            "autonomy": autonomy.of(o),
            "folder": paths.rel(loop_dir(o))}


def _closed_plan():
    """The dependencies.graph refusals of the plan; any of them closes every loop."""
    import yaml
    try:
        doc = goals.load()[1]
    except (yaml.YAMLError, UnicodeDecodeError):  # P2-208 (J04e)
        return [UNREADABLE]
    if not isinstance(doc, dict):
        return [UNREADABLE]
    return [text for where, text in goals.context_issues(doc) if where == "dependencies"]


# Q-J04c-1 (J04d): the same refusals, in words a non-technical user reads.
PLAIN_REASONS = {
    UNREADABLE: "the goals file is written in a form acaOS cannot read",
    "invalid objective tree": "the list of goals is written in a form acaOS cannot read",
    "invalid subgoal": "a sub-goal is written in a form acaOS cannot read",
    "invalid or duplicate objective id": "two goals have the same name tag, or a goal has a tag acaOS cannot read",
    "invalid relations": "the links between goals are written in a form acaOS cannot read",
    "unknown dependency target or relation": "a goal is linked to a goal that does not exist",
    "duplicate or self relationship": "a link between goals is written twice, or a goal is linked to itself",
    "dependency cycle": "some goals wait for each other in a circle",
}


def plan_alert():
    """One sentence for the session start when the plan closes every loop, else None."""
    closed = _closed_plan()
    if not closed:
        return None
    reasons = list(dict.fromkeys(PLAIN_REASONS.get(text, "the goals plan has a mistake") for text in closed))
    return ("**Goals on hold**: your goal routines cannot run because {}; "
            "ask your assistant to fix your goals plan.".format(" and ".join(reasons)))


def due(scheduled_only=False):
    # P2-207 (J04c): a plan dependencies.graph refuses (duplicate ids, among
    # others) closes every loop; say why instead of an empty list.
    closed = _closed_plan()
    if closed:
        raise LoopError("invalid plan in config/objectives.yaml: {} (goals.context_issues)".format("; ".join(closed)))
    candidates = scheduled_objectives() if scheduled_only else objectives()
    found = [s for s in (status(o) for o in candidates) if s["due"]]
    # From E (Q-J04b-2, Expert 25/10 11:40): the highest priority first.
    # P2-210 (J04e): ties, and goals without a priority, keep the file order
    # (the person's order, as in V1), not the id order: the sort is stable.
    return sorted(found, key=lambda s: s["priority"] if type(s["priority"]) is int else float("inf"))


def stats(oid):
    """What the feedback says about the loop, tied to its objective."""
    o = objective(oid)
    rows = []
    for folder in _case_folders(o):
        state = store.load(folder / "case.json")
        rows.append({"case": folder.name, "created": state.get("created"),
                     "answers": read_feedback(folder)})
    answered = [r for r in rows if r["answers"]]
    done = [str(r["answers"].get("done", "")).lower() for r in answered]

    def numbers(key):
        out = []
        for r in answered:
            m = re.search(r"[-+]?\d+(?:[.,]\d+)?", r["answers"].get(key, ""))
            if m:
                out.append(float(m.group(0).replace(",", ".")))
        return out

    def mean(values):
        return round(sum(values) / len(values), 2) if values else None

    return {"objective": oid, "family": o["family"], "cases": len(rows),
            "with_feedback": len(answered),
            "done": sum(d.startswith("yes") for d in done),
            "partial": sum(d.startswith("partial") for d in done),
            "not_done": sum(d.startswith(("no", "late")) for d in done),
            "mean_adjust": mean(numbers("adjust")),
            "mean_mood": mean(numbers("mood")),
            "measures": [{"date": r["created"], "value": r["answers"]["measure"]}
                         for r in answered if r["answers"].get("measure")],
            "rules": learning(o).get("rules", [])}


def cockpit(limit=30):
    """Every loop as the cockpit shows it: its state, what it prepares, its
    rules, and its latest cases with their form (desktop/, the adaptive view).
    The cockpit computes nothing itself: it reads this."""
    loops = []
    for o in objectives():
        doc = learning(o)
        processed = set(doc.get("processed", []))
        cases = []
        for folder in reversed(_case_folders(o)[-limit:]):
            state = store.load(folder / "case.json")
            body = folder / "CASE.md"
            form = read_form(folder)
            cases.append({"id": folder.name, "title": state.get("title", folder.name),
                          "created": state.get("created"), "status": state.get("status"),
                          "kind": state.get("kind"), "data": state.get("data"),
                          "folder": str(folder),
                          "body": body.read_text(encoding="utf-8") if body.exists() else "",
                          "form": form,
                          "answers": {q["key"]: q["answer"] for q in form},
                          "answered": any(item["answer"] for item in form),
                          "learned": folder.name in processed})
        loop = spec(o)
        chart = loop["view"]["chart"]
        series = []
        if chart:
            for case in reversed(cases):
                m = re.search(r"[-+]?\d+(?:[.,]\d+)?", next(
                    (q["answer"] for q in case["form"] if q["key"] == chart), ""))
                if m:
                    series.append({"date": case["created"],
                                   "value": float(m.group(0).replace(",", "."))})
        entry = dict(status(o), description=o.get("description", ""),
                     feedback=loop["feedback"], view=loop["view"], series=series,
                     rules=doc.get("rules", []),
                     changes=doc.get("changes", [])[-5:], cases=cases)
        # The screens this loop's view picked, computed here: the cockpit
        # draws them and computes nothing (lib/acaos/templates.py).
        entry["screens"] = [templates.screen(name, cases, entry) for name in loop["view"]["screens"]]
        loops.append(entry)
    from . import model
    return {"difficulty": difficulty(), "onboarded": model.onboarded(), "loops": loops}
