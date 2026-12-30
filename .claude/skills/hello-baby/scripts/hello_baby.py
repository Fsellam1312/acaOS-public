"""
Tool: hello-baby - writes the context files of the first-run welcome.

Takes the structured answers of the interview and writes them consistently:
  - config/spaces.yaml     the life spaces (source of truth)
  - context/my-business.md  the spaces skeleton (the agent enriches it after)
  - context/my-voice.md     the voice skeleton (the agent enriches it after)
  - config/preferences.yaml language, country, timezone, difficulty, the
    default autonomy, the agent (targeted edit: the file's comments are
    preserved)
  - config/objectives.yaml  the goal tree of each space (schema, ids and
    defaults are the script's job; the agent only passes the WHAT): each
    leaf with its verb (hunt, train, build, grow), each goal with its
    autonomy and its sensitive flag (lib/acaos/autonomy.py)
  - context/comfort.yaml    the comfort profile the interview seeded
  - data/asks.json          the user's answer to the routine offer
  - the goal packs: when the answers name the packs to keep, those are
    installed and every other pack is parked in .claude/skills-catalog/
    (lib/acaos/packs.py); kernel skills never move

Then it retires the template's example data that no longer belongs to any
space (moved into .backups/examples-<timestamp>/, never deleted), regenerates
the views and runs the health check. A backup is taken before anything is
written.

Every answer is also saved the moment it is given (--save): the settings
(language, country, timezone, level, agent) land in config/preferences.yaml
at once, so the cockpit switches language right away, and the whole answer
goes into the draft data/onboarding.json with the step reached. A welcome
cut short (window closed, new chat) resumes from the draft (--resume)
instead of starting over in English.

Usage:
  python .claude/skills/hello-baby/scripts/hello_baby.py --answers '<JSON>'
  python .claude/skills/hello-baby/scripts/hello_baby.py --save '<partial JSON>' [--step <name>]
  python .claude/skills/hello-baby/scripts/hello_baby.py --resume
  python .claude/skills/hello-baby/scripts/hello_baby.py --retire-examples

The expected JSON is documented in the skill's SKILL.md. The script is
idempotent: replaying it with the same answers writes the same files.
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "lib"))
from acaos import agents, asks, autonomy, comfort, goals, model, packs, paths, store  # noqa: E402
import yaml  # noqa: E402  (after acaos: it switches to the recorded Python first)

ROOT = paths.ROOT

# sha256 of config/coherence-supports.yaml as shipped (line endings
# normalized to LF). Only the untouched template file is retired: a copy the
# user customized is theirs and stays.
SHIPPED_COHERENCE_SHA256 = "3772b7dad31ee64be7a57afb5cad7a8d811bebac7ace602ff5ecdf1304fea679"

# What replaces the example coherence file: same place, nothing to compare
# yet. The shipped example stays readable in the retirement folder.
EMPTY_COHERENCE = """# Coherence between the user's public supports.
#
# One value, one source, every support displaying it says the same thing.
# Read by: scripts/healthcheck.py --section coherence. Written empty by the
# hello-baby welcome; the template's example lies in
# .backups/examples-<timestamp>/config/coherence-supports.yaml.

recapture_days: 30
captures: []
globs: []
values: []
"""

KPI_TYPES =("cumulative", "stock")
KPI_SOURCES = ("manual", "tracking")
TARGET_STATUSES = ("valid", "to_confirm", "no_target")
DIFFICULTIES = (1, 2, 3, 4, 5)


def q(value):
    """A YAML scalar, safely quoted (a JSON string is valid YAML)."""
    return json.dumps(str(value), ensure_ascii=False)


def slugify(text):
    """Technical slug: lowercase, digits, hyphens. Empty when nothing viable.

    Accents fold to their letter ("Santé" -> "sante", "Séances" -> "seances")
    rather than cutting the word.
    """
    import unicodedata
    text = str(text).replace("œ", "oe").replace("Œ", "Oe").replace("æ", "ae").replace("Æ", "Ae")
    folded = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", folded.lower()).strip("-")
    return slug


def write_spaces(spaces, root):
    lines = [
        "# The life spaces followed by acaOS. Source of truth: this file.",
        "#",
        "# Written by hello-baby on {}. By hand, keep the format: display name,".format(
            datetime.now().strftime("%Y-%m-%d")),
        "# technical slug (lowercase, digits, hyphens), nature in one sentence.",
        "# Without this file, the engine falls back to the two example spaces.",
        "",
        "schema: 1",
        "",
        "spaces:",
    ]
    for space in spaces:
        lines += [
            "  - name: {}".format(q(space["name"])),
            "    slug: {}".format(q(space["slug"])),
            "    nature: {}".format(q(space.get("nature", ""))),
        ]
        lines.append("")
    path = root / "config" / "spaces.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(lines), encoding="utf-8")
    return path


def write_business(spaces, root):
    sections = [
        "# My Business",
        "",
        "> **What this file is authoritative for:** the spaces, the clients, the",
        "> proofs, the public positioning. It does **not** set the",
        "> **tone and signature** (`context/my-voice.md`), or the **measured",
        "> objectives** (`config/objectives.yaml`). When this file seems to",
        "> contradict one of them, this file is wrong. Full map:",
        "> `docs/SOURCES-OF-TRUTH.md`.",
        "",
        "Written by the `hello-baby` welcome on {}. Enrich each space as you use".format(
            datetime.now().strftime("%Y-%m-%d")),
        "the OS: one space per section, in order of importance.",
        "",
    ]
    for space in spaces:
        sections += [
            "## Space {} (`{}`)".format(space["name"], space["slug"]),
            "",
            "**Nature:** {}".format(space.get("nature", "(to fill in)")),
            "",
            "### What we track there",
            "",
            space.get("track", "(to fill in)"),
            "",
            "### Objectives",
            "",
            "Owned by `config/objectives.yaml` (identity `{}`).".format(space["slug"]),
        ]
        sections += ["", "### Clients, counterparties, constraints", "",
                     "(from the interview - to enrich)", ""]
    path = root / "context" / "my-business.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join(sections), encoding="utf-8")
    return path


def write_voice(voice, root):
    content = """# My Voice

> **What this file is authoritative for:** how the OS writes FOR the user
> (contents, messages, documents). The OS's own voice lives in
> `context/os-voice.md`.

Written by the `hello-baby` welcome on {date}. Enrich the registers as you
use the OS: the more precise this file, the better the produced writing.

## Style

{style}

## A text that sounds right

{example}

## Forbidden

{forbidden}

## Signature

{signature}
""".format(date=datetime.now().strftime("%Y-%m-%d"),
           style=voice.get("style", "(to fill in)"),
           example=voice.get("example", "(to fill in)"),
           forbidden=voice.get("forbidden", "(to fill in)"),
           signature=voice.get("signature", "(to fill in)"))
    path = root / "context" / "my-voice.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8")
    return path


def update_preferences(answers, root, onboarded=True):
    """Targeted edit of preferences.yaml. `onboarded` False (a --save during
    the welcome) writes the settings without leaving the demo mode."""
    path = root / "config" / "preferences.yaml"
    if not path.exists():
        return None
    text = path.read_text(encoding="utf-8")
    for key in ("language", "timezone", "country", "agent"):
        value = answers.get(key)
        if not value:
            continue
        pattern = r'(?m)^({}):\s*"?[^"\n]*"?\s*(#.*)?$'.format(key)

        def replace(m):
            comment = (" " + m.group(2)) if m.group(2) else ""
            return '{}: "{}"{}'.format(key, value, comment)

        if re.search(pattern, text):
            text = re.sub(pattern, replace, text, count=1)
        else:
            if not text.endswith("\n"):
                text += "\n"
            text += '{}: "{}"\n'.format(key, value)
    for key in ("difficulty", "autonomy"):
        value = answers.get(key)
        if value is None:
            continue
        pattern = r"(?m)^{}:\s*\d+".format(key)
        line = "{}: {}".format(key, int(value))
        if re.search(pattern, text):
            text = re.sub(pattern, line, text, count=1)
        else:
            if not text.endswith("\n"):
                text += "\n"
            text += line + "\n"
    # The cockpit leaves its demo mode once this is set (lib/acaos/model.py
    # onboarded()): the day the user made the OS theirs.
    if onboarded:
        stamp = 'onboarded: "{}"'.format(datetime.now().strftime("%Y-%m-%d"))
        if re.search(r"(?m)^onboarded:.*$", text):
            text = re.sub(r"(?m)^onboarded:.*$", stamp, text, count=1)
        else:
            if not text.endswith("\n"):
                text += "\n"
            text += stamp + "\n"
    path.write_text(text, encoding="utf-8")
    return path


class AnswerError(ValueError):
    """An answer the script refuses, before writing anything."""


def _unique_id(raw, title, fallback, taken):
    base = slugify(raw.get("id") or title)[:60].strip("-") or fallback
    oid, n = base, 2
    while oid in taken:
        oid, n = "{}-{}".format(base, n), n + 1
    taken.add(oid)
    return oid


def _family(raw, title):
    """The verb of an answer: one of the four, a retired name read as its
    successor, refused otherwise."""
    name = raw.get("family")
    if name is None:
        return None
    family = packs.family(name)
    if family is None:
        raise AnswerError("family must be one of {}: {}".format(packs.FAMILIES, title))
    return family


def _autonomy(raw, title):
    """A goal's autonomy from the interview, or None (the default applies).
    At onboarding the risks of each level were said while choosing it; a
    sensitive goal still stays at 1, and level 4 needs its listed actions."""
    value = raw.get("autonomy")
    if value is None:
        return None
    if not isinstance(value, dict):
        value = {"level": value}
    level, target = value.get("level", 1), value.get("target", value.get("level", 1))
    if level not in autonomy.LEVELS or target not in autonomy.LEVELS:
        raise AnswerError("autonomy level and target are 1 to 4: " + title)
    if raw.get("sensitive") is True and max(level, target) > autonomy.SENSITIVE_LEVEL:
        raise AnswerError("a sensitive goal stays at autonomy 1 (prepare): " + title)
    allowed = [str(a).strip() for a in value.get("allowed") or [] if str(a).strip()]
    if level == 4 and not allowed:
        raise AnswerError("autonomy 4 needs the actions it may do alone (allowed): " + title)
    entry = {"level": level, "target": max(level, target)}
    if allowed:
        entry["allowed"] = allowed
    entry["since"] = date.today().isoformat()
    return entry


def _subgoal_entry(raw, parent, taken):
    """One sub-goal: its own id, title and verb. It loops on its own."""
    if isinstance(raw, str):
        raw = {"title": raw}
    if not isinstance(raw, dict) or not str(raw.get("title", "")).strip():
        raise AnswerError("sub-goal without a title in objective " + parent)
    title = str(raw["title"]).strip()
    entry = {"id": _unique_id(raw, title, parent + "-step", taken), "title": title}
    family = _family(raw, title)
    if family:
        entry["family"] = family
    if raw.get("routine") is False:
        entry["routine"] = False
    if raw.get("description"):
        entry["description"] = str(raw["description"]).strip()
    return entry


def _kpi_entry(k, oid):
    """One KPI of an objective, checked against the allowed types and sources."""
    if isinstance(k, str):
        k = {"label": k}
    label = str((k or {}).get("label", "")).strip()
    if not label:
        raise AnswerError("KPI without a label in objective " + oid)
    kpi = {
        "key": slugify(k.get("key") or label).replace("-", "_"),
        "label": label,
        "type": k.get("type", "cumulative"),
        "source": k.get("source", "manual"),
    }
    for field in ("event", "statuses", "period_bounded"):
        if k.get(field) is not None:
            kpi[field] = k[field]
    kpi["target"] = k.get("target")
    kpi["target_status"] = k.get("target_status") or (
        "no_target" if k.get("target") is None else "to_confirm")
    if kpi["type"] not in KPI_TYPES:
        raise AnswerError("KPI type must be one of {}: {}".format(KPI_TYPES, label))
    if kpi["source"] not in KPI_SOURCES:
        raise AnswerError("KPI source must be one of {}: {}".format(KPI_SOURCES, label))
    if kpi["target_status"] not in TARGET_STATUSES:
        raise AnswerError("target_status must be one of {}: {}".format(
            TARGET_STATUSES, label))
    return kpi


def _final_goal(final_goal):
    """The final goal of an objective: a label, or a dict with its target."""
    if isinstance(final_goal, str):
        final_goal = {"label": final_goal, "target": 1}
    if isinstance(final_goal, dict):
        final_goal = dict(final_goal)
        final_goal.setdefault("target", 1)
        final_goal.setdefault("target_status", "to_confirm")
        if final_goal["target_status"] not in TARGET_STATUSES:
            raise AnswerError("final_goal target_status must be one of "
                              + ", ".join(TARGET_STATUSES))
    else:
        final_goal = None
    return final_goal


def _objective_entry(raw, slug, taken):
    """One objectives.yaml entry from an answer (a title, or a dict)."""
    if isinstance(raw, str):
        raw = {"title": raw}
    if not isinstance(raw, dict) or not str(raw.get("title", "")).strip():
        raise AnswerError("objective without a title in space " + slug)
    title = str(raw["title"]).strip()
    oid = _unique_id(raw, title, slug + "-goal", taken)

    kpis = [_kpi_entry(k, oid) for k in raw.get("kpis") or []]

    final_goal = _final_goal(raw.get("final_goal"))

    family = _family(raw, title)
    subgoals = [_subgoal_entry(s, oid, taken) for s in raw.get("subgoals") or []]
    if subgoals and family:
        raise AnswerError("a goal with sub-goals carries its verbs on them, "
                          "not on itself: " + title)

    sources = {k["source"] for k in kpis} - {"manual"}
    entry = {"id": oid, "identity": slug, "title": title,
             "priority": raw.get("priority", len(taken))}
    if family:
        entry["family"] = family
    if subgoals:
        entry["subgoals"] = subgoals
    if raw.get("pack"):
        entry["pack"] = str(raw["pack"])
    if raw.get("routine") is False:
        # Tracked by hand: no autonomous loop (a medical treatment).
        entry["routine"] = False
    if raw.get("sensitive") is True:
        # An addiction, mental health: a guarded routine (lib/acaos/autonomy.py).
        entry["sensitive"] = True
    level = _autonomy(raw, title)
    if level:
        entry["autonomy"] = level
    if raw.get("description"):
        entry["description"] = str(raw["description"]).strip()
    entry["measure"] = {"source": sources.pop() if len(sources) == 1 else "manual",
                        "kpis": kpis, "final_goal": final_goal}
    return entry


def build_objectives(spaces, answers, root):
    """The new objectives.yaml content: header, period, objectives.

    Merge rule, with no knowledge of which objectives are examples:
    - an objective whose identity is no longer a space is dropped (it could
      only be an "identity not settled" error);
    - a space that received objectives in the answers gets exactly those
      (replaying the same answers writes the same file);
    - the objectives of the other spaces are kept as they are.
    """
    path = root / "config" / "objectives.yaml"
    text = path.read_text(encoding="utf-8") if path.exists() else ""
    header = goals.header(text)
    current = (yaml.safe_load(text) or {}) if text else {}

    slugs = {s["slug"] for s in spaces}
    answered = {s["slug"] for s in spaces if s["objectives"]}
    kept = [o for o in current.get("objectives") or []
            if str((o or {}).get("identity", "")).strip().lower() in slugs - answered]
    taken = {o.get("id") for o in kept} | {
        s.get("id") for o in kept for s in (o or {}).get("subgoals") or [] if isinstance(s, dict)}
    new = []
    for space in spaces:
        for raw in space["objectives"]:
            new.append(_objective_entry(raw, space["slug"], taken))

    period = answers.get("period")
    if not isinstance(period, dict) or not period.get("start") or not period.get("end"):
        start = date.today()
        # Shown as is in the cockpit: named in the user's language.
        name = "90 prochains jours" if str(answers.get("language", "")).lower().startswith("fr") \
            else "Next 90 days"
        period = {"name": name, "start": start.isoformat(),
                  "end": (start + timedelta(days=90)).isoformat()}
    doc = {"schema": current.get("schema", 3), "period": period,
           "objectives": kept + new}
    return path, goals.dump(header, doc)


def _move_to(retired_dir, path):
    target = retired_dir / paths.rel(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(str(path), str(target))
    return target


EXAMPLE_NAME = re.compile(r"(?:^|[-_:])example(?:[-_]|$)", re.IGNORECASE)


def _example_record(record):
    """A record the template ships as an example, by its explicit marker."""
    if not isinstance(record, dict):
        return False
    if record.get("example") is True:
        return True
    return any(str(record.get(key, "")).startswith("example-") or ":example-" in str(record.get(key, ""))
               for key in ("id", "ref"))


def _retire_example_data(retired_dir):
    """The example records of every data/ registry, and the example folders."""
    retired = []
    data = paths.DATA
    if not data.exists():
        return retired
    for file in sorted(data.rglob("*.json")):
        rel = paths.rel(file)
        if rel.startswith(("data/generated/", "data/routines-claude/")) or file == paths.ONBOARDING:
            continue
        try:
            doc = json.loads(file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(doc, dict):
            continue
        gone = {key: [r for r in value if _example_record(r)]
                for key, value in doc.items() if isinstance(value, list)}
        gone = {key: rows for key, rows in gone.items() if rows}
        if not gone:
            continue
        copy = retired_dir / rel
        copy.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(str(file), str(copy))
        for key, rows in gone.items():
            doc[key] = [r for r in doc[key] if r not in rows]
            retired += ["{}[{}]".format(rel, r.get("id") or r.get("ref")) for r in rows]
        store.save(file, doc)
    for folder in sorted((d for d in data.rglob("*") if d.is_dir() and EXAMPLE_NAME.search(d.name)),
                         key=lambda d: len(d.parts)):
        if folder.exists():
            _move_to(retired_dir, folder)
            retired.append(paths.rel(folder))
    return retired


def retire_examples(slugs, root, stamp):
    """Move the template's example data that no space owns anymore.

    Only records the template marks as examples are moved: an id starting
    with "example-", a ref like "apec:example-1", `example: true`, and the
    data folders named after an example (`apec-example-1`). The marker is
    enough: a space that reuses the template's slug (music) still loses the
    template's examples (2026-11-29: `tracking-contacts` survived that way).
    Real records are never touched. Everything moved lands in
    .backups/examples-<stamp>/, with the same relative path.
    """
    retired_dir = paths.BACKUPS / "examples-{}".format(stamp)
    retired = []

    for tracking_file in paths.TRACKING_REGISTRIES.values():
        if not tracking_file.exists():
            continue
        doc = store.load(tracking_file)
        entries = doc.get("entries", [])
        gone = [e for e in entries if _example_record(e)]
        if gone:
            copy = retired_dir / paths.rel(tracking_file)
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(tracking_file), str(copy))
            # The registry stays in place, even empty: skills and docs cite it.
            doc["entries"] = [e for e in entries if e not in gone]
            store.save(tracking_file, doc)
            retired += ["{}[{}]".format(paths.rel(tracking_file), e.get("id")) for e in gone]

    if paths.OBJECTIVES.exists():
        # Example objectives still tagged with a space that is gone (an
        # install onboarded before hello-baby wrote objectives.yaml).
        text = paths.OBJECTIVES.read_text(encoding="utf-8")
        doc = yaml.safe_load(text) or {}
        objectives = doc.get("objectives") or []
        gone = [o for o in objectives if isinstance(o, dict) and o.get("example") is True]
        if gone:
            copy = retired_dir / paths.rel(paths.OBJECTIVES)
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(str(paths.OBJECTIVES), str(copy))
            header = goals.header(text)
            doc["objectives"] = [o for o in objectives if o not in gone]
            store.write_atomic(paths.OBJECTIVES, goals.dump(header, doc))
            retired += ["{}[{}]".format(paths.rel(paths.OBJECTIVES), o.get("id")) for o in gone]

    retired += _retire_example_data(retired_dir)

    if paths.COHERENCE.exists():
        raw =paths.COHERENCE.read_bytes().replace(b"\r\n", b"\n")
        if hashlib.sha256(raw).hexdigest() == SHIPPED_COHERENCE_SHA256:
            _move_to(retired_dir, paths.COHERENCE)
            store.write_atomic(paths.COHERENCE, EMPTY_COHERENCE)
            retired.append(paths.rel(paths.COHERENCE))

    return {"retired": retired,
            "into": paths.rel(retired_dir) if retired else None}

# The template's fictional vault: one tree per example identity, and its root
# MOC. Retired (moved, never deleted) when no space carries that slug.
TEMPLATE_VAULT = ("freelance", "music")
VAULT_WORDS = {
    "fr": {"home": "Accueil", "entry": "Point d'entrée de ton Brain : un espace par ligne.",
           "goals": "Objectifs", "notes": "Notes", "none": "Aucun objectif pour l'instant.",
           "feed": "Rien encore. Dis à acaOS ce que tu sais de ce sujet, il en fera des notes ici.",
           "why": "Pourquoi", "end": "But final", "verb": "Verbe", "parts": "Sous-objectifs",
           "set_aside": "mis de côté", "banner": "Première version écrite à l'onboarding depuis "
           "config/objectives.yaml, qui fait foi. Complète cette note librement."},
    "en": {"home": "Home", "entry": "Entry point of your Brain: one space per line.",
           "goals": "Goals", "notes": "Notes", "none": "No goal yet.",
           "feed": "Nothing yet. Tell acaOS what you know about this, it will turn it into notes here.",
           "why": "Why", "end": "End goal", "verb": "Verb", "parts": "Sub-goals",
           "set_aside": "set aside", "banner": "First version written at onboarding from "
           "config/objectives.yaml, which stays the source. Add to this note freely."},
}


def _note_name(text):
    """A file name Obsidian can link: no brackets nor link characters."""
    return re.sub(r'[\\/:*?"<>|\[\]#^]+', "-", str(text)).strip(" .-") or "note"


def _front(title, kind, identity):
    return "---\ntitle: {}\ntype: {}\nidentity: {}\n---\n\n".format(
        json.dumps(title, ensure_ascii=False), kind, identity)


def _spaces_on_file():
    """The spaces of config/spaces.yaml (all of them, after the merge)."""
    try:
        data = yaml.safe_load((ROOT / "config" / "spaces.yaml").read_text(encoding="utf-8")) or {}
    except (OSError, yaml.YAMLError):
        return []
    return [s for s in data.get("spaces") or [] if isinstance(s, dict) and s.get("slug")]


def seed_vault(spaces, root, stamp):
    """A first version of the Brain, right after the welcome.

    The template's example trees no space owns are moved to
    .backups/examples-<stamp>/ (never deleted). Then each space gets its MOC
    and one note per goal, and the home MOC links the spaces. A note that
    already exists is never overwritten: replaying only fills what is missing.
    """
    vault = root / "acaBrain"
    try:
        lang = (yaml.safe_load((root / "config" / "preferences.yaml").read_text(encoding="utf-8")) or {}).get("language")
    except (OSError, yaml.YAMLError):
        lang = None
    words = VAULT_WORDS.get(lang, VAULT_WORDS["en"])
    slugs = {s["slug"] for s in spaces}
    retired_dir = paths.BACKUPS / "examples-{}".format(stamp)
    retired, written = [], []
    for ident in TEMPLATE_VAULT:
        if ident in slugs:
            continue
        for path in (vault / ident, vault / "_MOC-{}.md".format(ident.capitalize())):
            if path.exists():
                _move_to(retired_dir, path)
                retired.append(paths.rel(path))
    home = vault / "_MOC-Home.md"
    if home.exists() and "[[_MOC-Freelance]]" in home.read_text(encoding="utf-8"):
        _move_to(retired_dir, home)
        retired.append(paths.rel(home))

    try:
        tree = yaml.safe_load((root / "config" / "objectives.yaml").read_text(encoding="utf-8")) or {}
    except (OSError, yaml.YAMLError):
        tree = {}
    objectives = [o for o in tree.get("objectives") or [] if isinstance(o, dict)]

    def write(path, text):
        if path.exists():
            return
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        written.append(paths.rel(path))

    mocs = []
    for space in spaces:
        name, slug = space.get("name") or space["slug"], space["slug"]
        moc = "_MOC-{}".format(_note_name(name))
        mocs.append(moc)
        own = [o for o in objectives if o.get("identity") == slug]
        links = []
        for o in own:
            title = o.get("title") or o.get("id")
            note = _note_name(title)
            links.append(note)
            body = [_front(title, "goal", slug), "# {}\n".format(title),
                    "> {}\n".format(words["banner"]), "Espace : [[{}]]\n".format(moc)
                    if words is VAULT_WORDS["fr"] else "Space: [[{}]]\n".format(moc)]
            if o.get("availability") == "deferred":
                body.append("_({})_\n".format(words["set_aside"]))
            if o.get("description"):
                body.append("## {}\n\n{}\n".format(words["why"], o["description"]))
            final = (o.get("measure") or {}).get("final_goal") or o.get("final_goal")
            if isinstance(final, dict):
                final = final.get("label") or final.get("text")
            if final:
                body.append("## {}\n\n{}\n".format(words["end"], final))
            if o.get("family"):
                body.append("## {}\n\n{}\n".format(words["verb"], o["family"]))
            subs = [s for s in o.get("subgoals") or [] if isinstance(s, dict)]
            if subs:
                body.append("## {}\n\n{}\n".format(words["parts"], "\n".join(
                    "- {} ({})".format(s.get("title") or s.get("id"), s.get("family", "")) for s in subs)))
            write(vault / slug / "objectifs" / "{}.md".format(note), "\n".join(body))
        goals_list = "\n".join("- [[{}]]".format(n) for n in links) or words["none"]
        write(vault / slug / "{}.md".format(moc), _front("MOC - " + name, "moc", slug)
              + "# {}\n\n{}\n\n- [[_MOC-Home]]\n\n## {}\n\n{}\n\n## {}\n\n{}\n".format(
                  name, space.get("nature", ""), words["goals"], goals_list, words["notes"], words["feed"]))
    write(home, _front("MOC - " + words["home"], "moc", "common")
          + "# acaBrain\n\n{}\n\n{}\n\n- [[00-DOCTRINE]]\n".format(
              words["entry"], "\n".join("- [[{}]]".format(m) for m in mocs)))
    out = {"vault_written": written}
    if retired:
        out["vault_retired"] = retired
        out["vault_retired_into"] = paths.rel(retired_dir)
    return out


def _run(script, *args):
    """Run a sibling OS script on the same root. None when it is not there."""
    path = ROOT / "scripts" / script
    if not path.exists():
        return None
    env = dict(os.environ, ACAOS_ROOT=str(ROOT))
    return subprocess.run([sys.executable, str(path)] + list(args), cwd=str(ROOT),
                          env=env, capture_output=True, text=True, encoding="utf-8")


def backup_first():
    done = _run("backup.py", "create", "--label", "before-hello-baby")
    if done is None:
        return "skipped: scripts/backup.py not found"
    return "ok" if done.returncode == 0 else "failed: " + (done.stderr or done.stdout)[-300:]


def finish():
    """Regenerate the views, then report the health check totals."""
    _run("render_views.py")
    _run("agents.py", "render")
    done = _run("healthcheck.py", "--no-log", "--format", "json")
    if done is None:
        return None
    try:
        report = json.loads(done.stdout)
    except ValueError:
        return {"error": (done.stderr or done.stdout)[-300:]}
    return {"totals": report.get("totals"),
            "errors": [{"where": e.get("where"), "what": e.get("what"), "fix": e.get("fix")}
                       for e in report.get("errors", [])]}


def _spaces(raw_spaces):
    """The life spaces of the answers: named, slugged, without duplicates."""
    spaces, seen = [], set()
    for raw in raw_spaces:
        name = str((raw or {}).get("name", "")).strip()
        slug = slugify(raw.get("slug") or name)
        if not name or not slug or slug in seen:
            continue
        seen.add(slug)
        spaces.append({"name": name, "slug": slug,
                       "nature": str(raw.get("nature", "")).strip(),
                       "track": str(raw.get("track", "")).strip(),
                       "objectives": list(raw.get("objectives") or [])})
    return spaces


def _check_settings(answers):
    """Check the settings of the answers; returns (comfort seed, kept packs)."""
    difficulty = answers.get("difficulty")
    if difficulty is not None and difficulty not in DIFFICULTIES:
        raise AnswerError("difficulty must be one of 1 to 5")
    if answers.get("autonomy") is not None and answers["autonomy"] not in autonomy.LEVELS:
        raise AnswerError("autonomy must be one of 1 to 4")
    if answers.get("agent") is not None and answers["agent"] not in [
            a["name"] for a in agents.AGENTS]:
        raise AnswerError("agent must be one of " + ", ".join(a["name"] for a in agents.AGENTS))
    if answers.get("routines") not in (None, "yes", "no"):
        raise AnswerError("routines is yes or no")
    seed = answers.get("comfort") or {}
    if not isinstance(seed, dict) or set(seed) - set(comfort.SETTABLE):
        raise AnswerError("comfort keys: " + ", ".join(comfort.SETTABLE))
    for key, value in seed.items():
        comfort._check(key, value)
    kept_packs = answers.get("packs")
    if kept_packs is not None:
        known = packs.inventory()
        for name in kept_packs:
            if name not in known or known[name]["pack"] is None:
                raise AnswerError("not a pack: {}".format(name))
    return seed, kept_packs


SAVED_AT_ONCE = ("language", "country", "timezone", "agent", "difficulty")


def read_draft():
    """The welcome so far: answers given, step reached. None when absent."""
    if not paths.ONBOARDING.exists():
        return None
    try:
        return json.loads(paths.ONBOARDING.read_text(encoding="utf-8"))
    except ValueError:
        return None


def save_answers(partial, step=None):
    """Save one answer the moment it is given.

    The settings go to preferences.yaml at once (without leaving the demo
    mode); the whole answer is merged into the draft, key by key (a key
    given again replaces the previous value). Validated before any write.
    """
    if not isinstance(partial, dict):
        raise AnswerError("the answer to save is a JSON object")
    for key in ("language", "country", "timezone"):
        value = partial.get(key)
        if value is not None and (not isinstance(value, str) or not value.strip()
                                  or len(value) > 64 or "\n" in value or '"' in value):
            raise AnswerError("{} is a short text".format(key))
    if "spaces" in partial and not _spaces(partial.get("spaces") or []):
        raise AnswerError("no valid space (name + slug required)")
    _check_settings(partial)
    settings = {k: partial[k] for k in SAVED_AT_ONCE if partial.get(k) is not None}
    if settings:
        update_preferences(settings, ROOT, onboarded=False)
    draft = merge_draft(partial, step)
    return {"status": "success", "saved": sorted(partial), "preferences": sorted(settings),
            "step": draft["step"]}


def merge_draft(partial, step=None):
    """Merge an answer into the draft data/onboarding.json (from E,
    hello_baby.py:584). A key given again replaces the previous value; each
    step is dated the first time it is reached, the start is kept, and the
    step "done" closes the draft. A closed draft starts over."""
    draft = read_draft() or {}
    if draft.get("done"):
        draft = {}
    now = datetime.now().isoformat(timespec="seconds")
    answers = dict(draft.get("answers") or {})
    answers.update(partial)
    steps = dict(draft.get("steps") or {})
    if step and step not in steps:
        steps[step] = now
    draft = {"answers": answers, "step": step or draft.get("step"), "steps": steps,
             "started": draft.get("started") or now, "updated": now}
    if step == "done":
        draft["done"] = now[:10]
    store.write_atomic(paths.ONBOARDING, json.dumps(draft, ensure_ascii=False, indent=2) + "\n")
    return draft


def machine_settings():
    """The machine's language, country and timezone, read only (from E,
    hello_baby.py:603): the welcome's first screen proposes them, the user
    confirms. The locale comes from LC_ALL, then LANG, then the system; the
    C and POSIX locales name no language. The zone comes from TZ, then
    /etc/timezone, then the /etc/localtime link. Nothing is written."""
    import locale
    import warnings
    code = os.environ.get("LC_ALL") or os.environ.get("LANG") or ""
    if not code or code.split(".")[0] in ("C", "POSIX"):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", DeprecationWarning)
            try:
                code = locale.getdefaultlocale()[0] or ""
            except ValueError:
                code = ""
    code = "" if code.split(".")[0] in ("C", "POSIX") else code
    match = re.match(r"([a-zA-Z]{2,3})(?:[_-]([a-zA-Z]{2}))?", code.split(".")[0])
    language = match.group(1).lower() if match else None
    country = match.group(2).upper() if match and match.group(2) else None
    zone = os.environ.get("TZ") or None
    if not zone:
        try:
            zone = Path("/etc/timezone").read_text(encoding="utf-8").strip() or None
        except OSError:
            target = os.path.realpath("/etc/localtime")
            zone = target.split("zoneinfo/", 1)[1] if "zoneinfo/" in target else None
    return {"language": language, "country": country, "timezone": zone}


def mark_draft_done():
    draft = read_draft()
    if draft is not None:
        draft["done"] = datetime.now().strftime("%Y-%m-%d")
        store.write_atomic(paths.ONBOARDING, json.dumps(draft, ensure_ascii=False, indent=2) + "\n")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--answers", help="JSON of the interview")
    parser.add_argument("--answers-stdin", action="store_true",
                        help="as --answers, the JSON on stdin (a text never goes by argv)")
    parser.add_argument("--save", help="JSON of the answers just given, saved at once")
    parser.add_argument("--save-stdin", action="store_true",
                        help="as --save, the JSON on stdin (a text never goes by argv)")
    parser.add_argument("--step", help="with --save: the step the welcome has reached")
    parser.add_argument("--resume", action="store_true",
                        help="print the draft of a welcome cut short")
    parser.add_argument("--machine", action="store_true",
                        help="print the machine's language, country and timezone")
    parser.add_argument("--retire-examples", action="store_true",
                        help="only retire the example data no space owns, then check")
    args = parser.parse_args()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")

    if args.resume:
        draft = read_draft()
        print(json.dumps({"status": "success", "onboarded": model.onboarded(),
                          "draft": draft if draft and not draft.get("done") else None},
                         ensure_ascii=False, indent=2))
        return 0
    if args.machine:
        print(json.dumps(dict({"status": "success"}, **machine_settings()), ensure_ascii=False))
        return 0
    if args.save is not None or args.save_stdin:
        try:
            if args.save is not None and args.save_stdin:
                raise AnswerError("--save or --save-stdin, not both")
            text = sys.stdin.buffer.read().decode("utf-8") if args.save_stdin else args.save
            result = save_answers(json.loads(text), args.step)
        except ValueError as err:
            # AnswerError, a comfort error and invalid JSON are all ValueErrors.
            print(json.dumps({"status": "error", "message": str(err)}, ensure_ascii=False))
            return 1
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0

    if args.answers is not None and args.answers_stdin:
        print(json.dumps({"status": "error", "message": "--answers or --answers-stdin, not both"}))
        return 1
    if args.answers_stdin:
        args.answers = sys.stdin.buffer.read().decode("utf-8")
        if not args.answers.strip():
            print(json.dumps({"status": "error", "message": "--answers-stdin: nothing on stdin"}))
            return 1

    if args.retire_examples and not args.answers:
        result = {"status": "success", "backup": backup_first()}
        result.update(retire_examples(set(model.IDENTITIES), ROOT, stamp))
        result.update(seed_vault(_spaces_on_file(), ROOT, stamp))
        result["health"] = finish()
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    if not args.answers:
        parser.error("--answers is required (or --save, --resume, --retire-examples alone)")

    try:
        answers = json.loads(args.answers)
    except ValueError as err:
        print(json.dumps({"status": "error", "message": "Invalid JSON: " + str(err)}))
        return 1

    spaces = _spaces(answers.get("spaces") or [])
    if not spaces:
        print(json.dumps({"status": "error",
                          "message": "no valid space (name + slug required)"}))
        return 1

    # Everything is validated before the first write.
    try:
        objectives_path, objectives_text = build_objectives(spaces, answers, ROOT)
        seed, kept_packs = _check_settings(answers)
    except (AnswerError, comfort.ComfortError) as err:
        print(json.dumps({"status": "error", "message": str(err)}, ensure_ascii=False))
        return 1

    backup = backup_first()
    written = {
        "spaces": str(write_spaces(spaces, ROOT)),
        "business": str(write_business(spaces, ROOT)),
        "voice": str(write_voice(answers.get("voice") or {}, ROOT)),
    }
    store.write_atomic(objectives_path, objectives_text)
    written["objectives"] = str(objectives_path)
    prefs = update_preferences(answers, ROOT)
    if prefs:
        written["preferences"] = str(prefs)

    for key, value in seed.items():
        comfort.set_value(key, value, "onboarding")
    if answers.get("routines"):
        asks.routine_answer(answers["routines"])
        written["routines"] = answers["routines"]

    folders = []
    for space in spaces:
        folder = ROOT / "data" / space["slug"]
        folder.mkdir(parents=True, exist_ok=True)
        folders.append(str(folder))

    result = {"status": "success", "backup": backup, "written": written,
              "data_folders": folders, "slugs": [s["slug"] for s in spaces]}
    if kept_packs is not None:
        result["packs"] = packs.keep_only(kept_packs)
    result.update(retire_examples({s["slug"] for s in spaces}, ROOT, stamp))
    result.update(seed_vault(_spaces_on_file(), ROOT, stamp))
    mark_draft_done()
    result["health"] = finish()
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
