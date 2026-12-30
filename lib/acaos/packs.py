"""Goal packs: the skills an OS installs according to its user's goals.

The kernel (onboarding, memory, tasks, research...) is always installed. A
pack is a skill folder carrying a `pack.yaml`: it serves one kind of goal
or is an optional utility. An
installed pack lives in .claude/skills/, a parked one in
.claude/skills-catalog/. Moving the folder is installing or parking it:
no other list says which packs are installed.

pack.yaml:
  kind:     goal | utility
  family:   hunt | train | build | grow   (goal packs only)
  serves:   ["find a job", ...]   hints hello-baby matches goals against
  requires: [<pack>, ...]         packs installed along with this one
  routine:  <routine key>         the pack's own routine (scripts/routines_claude.py):
                                  its objectives stay out of the generic goal loop

Every human goal is reached through four universal verbs, the loop
families. A verb belongs to an action:
a goal with sub-goals carries one verb per sub-goal.
  hunt   find one thing among many outside candidates: pick, act, follow up,
         won or lost (a job, clients, a flat, a car)
  train  repeated sessions that move a measure (learn to code, a language,
         an instrument; lose weight; drop a bad habit)
  build  create something from zero, it ends once it exists (a shop, a
         company, a channel, a house, a career change)
  grow   keep what exists alive and make it grow, upkeep included (a
         business, an audience, invoices and recurring admin)

`practice` and `run`, the names before 2026-09-27, are still read as `train`
and `grow` so an older install keeps its loops; `python scripts/loops.py
migrate-families` rewrites them.
"""

import shutil

import yaml

from . import paths

FAMILIES = ("hunt", "train", "build", "grow")
RETIRED_FAMILIES = {"practice": "train", "run": "grow"}
KINDS = ("goal", "utility")


def family(name):
    """The current name of a loop family, a retired name mapped to its
    successor, or None when the name is no family at all."""
    name = RETIRED_FAMILIES.get(name, name)
    return name if name in FAMILIES else None


class PackError(ValueError):
    """A pack operation refused before anything moved."""


def read(folder):
    """The pack.yaml of a skill folder, or None when it is a kernel skill."""
    file = folder / "pack.yaml"
    if not file.exists():
        return None
    data = yaml.safe_load(file.read_text(encoding="utf-8")) or {}
    return {
        "kind": data.get("kind", "goal"),
        "family": family(data.get("family")),
        "serves": [str(s) for s in data.get("serves") or []],
        "requires": [str(r) for r in data.get("requires") or []],
    }


def inventory():
    """Every skill, installed or parked: name -> {installed, pack}."""
    found = {}
    for installed, base in ((True, paths.SKILLS), (False, paths.CATALOG)):
        if not base.exists():
            continue
        for folder in sorted(p for p in base.iterdir() if p.is_dir()):
            if not (folder / "SKILL.md").exists() or folder.name in found:
                continue
            found[folder.name] = {"installed": installed, "pack": read(folder)}
    return found


def _with_requirements(names, skills):
    """The names plus everything they require, transitively."""
    wanted, queue = [], list(names)
    while queue:
        name = queue.pop(0)
        if name in wanted:
            continue
        if name not in skills:
            raise PackError("unknown skill: " + name)
        wanted.append(name)
        queue += (skills[name]["pack"] or {}).get("requires", [])
    return wanted


def _refresh_index(moved):
    """The skills index other agents read follows what is installed."""
    if moved:
        from . import agents
        agents.render(only=[agents.SKILLS_INDEX])


def install(names):
    """Move packs (and what they require) from the catalog into skills/."""
    skills = inventory()
    moved = []
    for name in _with_requirements(names, skills):
        if skills[name]["installed"]:
            continue
        paths.SKILLS.mkdir(parents=True, exist_ok=True)
        shutil.move(str(paths.CATALOG / name), str(paths.SKILLS / name))
        moved.append(name)
    _refresh_index(moved)
    return moved


def park(names):
    """Move packs from skills/ into the catalog. Kernel skills stay.

    Refused, before anything moves, when the name is a kernel skill or when
    an installed pack that stays still requires it. Data (data/<space>/) is
    never touched: parking a pack only stops Claude from loading it.
    """
    skills = inventory()
    names = [n for n in dict.fromkeys(names)]
    for name in names:
        if name not in skills:
            raise PackError("unknown skill: " + name)
        if skills[name]["pack"] is None:
            raise PackError("{} is a kernel skill: it cannot be parked".format(name))
    staying = [n for n, s in skills.items() if s["installed"] and n not in names]
    for other in staying:
        needs = set((skills[other]["pack"] or {}).get("requires", [])) & set(names)
        if needs:
            raise PackError("{} requires {}: park it too, or keep it".format(
                other, ", ".join(sorted(needs))))
    moved = []
    for name in names:
        if not skills[name]["installed"]:
            continue
        paths.CATALOG.mkdir(parents=True, exist_ok=True)
        shutil.move(str(paths.SKILLS / name), str(paths.CATALOG / name))
        moved.append(name)
    _refresh_index(moved)
    return moved


def keep_only(names):
    """Install the named packs and park every other pack. Kernel untouched.

    What onboarding runs once the user's goals are known.
    """
    skills = inventory()
    wanted = set(_with_requirements(names, skills))
    unwanted = [n for n, s in skills.items()
                if s["pack"] is not None and s["installed"] and n not in wanted]
    installed = install(sorted(wanted))
    parked = park(unwanted)
    return {"installed": installed, "parked": parked}
