"""The two layers of an install: the core, which a new version replaces, and
the user layer, which no update ever overwrites (foundations of 2026-09-27,
D16).

The folders stay where the documentation describes them; this module is the
manifest that says who owns each file.

  user layer   config/, context/, data/, acaBrain/, memory/, .env,
               .claude/settings.local.json, CLAUDE.local.md,
               .claude/skills-archive/, and every skill folder that is not a
               core skill (the ones the user or skill-creator made)
  core         everything else: lib/, scripts/, desktop/, docs/,
               .claude/rules|hooks|agents, settings.json, CLAUDE.md, the core
               skills, and three core files that live in user folders
               (config/prompts/, context/os-voice.md, acaBrain/00-DOCTRINE.md)

The template ships example files in the user layer (fictional spaces,
objectives, vault notes). They are seeds, and onboarding retires the ones the
user does not need: an update must not bring them back. So `apply` creates a
missing user file only when it is new in the template since the last apply
(a new config file a new core needs). Without a record of a previous apply,
it seeds only config/, never example content.

`apply` installs a version of the core from a folder (an unpacked release):
it replaces and adds core files, removes the core files a previous `apply`
installed and the new version dropped, and seeds missing user files. It never
writes an existing user file, never removes a file it did not install, and
copies every core file it replaces or removes to .backups/core-<timestamp>/
first. What it installed is recorded in .acaos/core-files.json, bookkeeping
that belongs to neither layer: losing it only means the next apply removes
nothing and seeds only config/.
"""

import hashlib
import json
import shutil
from datetime import datetime
from pathlib import Path

from . import paths

USER_PREFIXES = ("config/", "context/", "data/", "acaBrain/", "memory/",
                 ".claude/skills-archive/")
USER_FILES = (".env", ".claude/settings.local.json", "CLAUDE.local.md")
CORE_IN_USER_FOLDERS = ("config/prompts/", "context/os-voice.md",
                        "acaBrain/00-DOCTRINE.md")
SKILL_FOLDERS = (".claude/skills/", ".claude/skills-catalog/")

# The skills the template ships, installed or parked. Any other skill folder
# belongs to the user. A new core skill is added here (a test checks it).
CORE_SKILLS = frozenset({
    "artiste-voleur", "build", "grill-me", "grilling", "grow", "hello-baby", "hunt",
    "memory", "monitoring", "research", "scheduler", "skill-creator",
    "task-manager", "train", "weekly-review",
})

# Never part of either layer: tooling, caches, generated or local-only state.
SKIPPED_PARTS = {".git", ".backups", ".acaos", "node_modules", "__pycache__", ".ui-review",
                 ".obsidian", ".vscode", ".venv", "venv"}
# runtime/: Python, Node and Electron as published, shipped at the root of the
# Windows ZIP. Tooling, not acaOS content.
SKIPPED_PREFIXES = ("desktop/out/", "runtime/")
SKIPPED_SUFFIXES = (".pyc", ".pyo")

RECORD = Path(".acaos") / "core-files.json"


class LayerError(ValueError):
    """A layer operation refused before anything is written."""


def _skipped(rel):
    parts = rel.split("/")
    return (any(p in SKIPPED_PARTS for p in parts) or rel.startswith(SKIPPED_PREFIXES)
            or rel.endswith(SKIPPED_SUFFIXES))


def skill_of(rel):
    """The skill name of a path inside a skill folder, or None."""
    for prefix in SKILL_FOLDERS:
        if rel.startswith(prefix):
            name = rel[len(prefix):].split("/", 1)[0]
            return name if "/" in rel[len(prefix):] else None
    return None


def layer(rel):
    """'core' or 'user' for a path relative to the root, in / form."""
    rel = rel.replace("\\", "/")
    if rel.startswith(CORE_IN_USER_FOLDERS):
        return "core"
    if rel in USER_FILES or rel.startswith(USER_PREFIXES):
        return "user"
    skill = skill_of(rel)
    if skill is not None:
        return "core" if skill in CORE_SKILLS else "user"
    return "core"


def files(root):
    """Every file under root that belongs to a layer, as sorted / paths."""
    root = Path(root)
    found = []
    for path in root.rglob("*"):
        if path.is_file():
            rel = path.relative_to(root).as_posix()
            if not _skipped(rel):
                found.append(rel)
    return sorted(found)


def _digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def _located(root, rel):
    """Where a core skill file lives in this install: a parked pack sits in
    the catalog, an installed one in skills/, whatever the release says."""
    skill = skill_of(rel)
    if skill is None:
        return rel
    inner = rel.split("/", 3)[3]
    for prefix in SKILL_FOLDERS:
        if (Path(root) / prefix / skill).is_dir():
            return prefix + skill + "/" + inner
    return rel


def _record(root, key="files"):
    file = Path(root) / RECORD
    if not file.exists():
        return None
    return set(json.loads(file.read_text(encoding="utf-8")).get(key, []))


def status(root=None):
    """What this install holds, layer by layer, and the files that sit in a
    core folder without being core ones an `apply` installed: they would be
    left in place, but they are in the wrong layer."""
    root = Path(root or paths.ROOT)
    core, user = [], []
    for rel in files(root):
        (core if layer(rel) == "core" else user).append(rel)
    record = _record(root)
    strays = sorted(set(core) - record) if record is not None else []
    user_skills = sorted({skill_of(r) for r in user if skill_of(r)})
    return {"core": len(core), "user": len(user), "user_skills": user_skills,
            "recorded": record is not None, "strays": strays}


def apply(source, root=None, dry_run=False, stamp=None):
    """Install the core of `source` into `root`, seed missing user files.
    Returns what was (or would be) added, replaced, removed and seeded."""
    source, root = Path(source), Path(root or paths.ROOT)
    if not source.is_dir():
        raise LayerError("source is not a folder: {}".format(source))
    if source.resolve() == root.resolve():
        raise LayerError("source and install are the same folder")
    shipped = files(source)
    if not any(r.startswith("lib/acaos/") for r in shipped):
        raise LayerError("source does not look like an acaOS release (no lib/acaos/)")

    report = {"added": [], "replaced": [], "removed": [], "seeded": [],
              "kept_user": 0, "dry_run": dry_run}
    backup = root / ".backups" / "core-{}".format(
        stamp or datetime.now().strftime("%Y%m%d-%H%M%S"))

    def save(rel):
        target = backup / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(root / rel, target)

    installed = set()
    known_seeds = _record(root, "seeds")
    for rel in shipped:
        src = source / rel
        if layer(rel) == "user":
            dest = root / rel
            if dest.exists():
                report["kept_user"] += 1
                continue
            new_seed = (rel not in known_seeds if known_seeds is not None
                        else rel.startswith("config/"))
            if not new_seed:
                continue
            report["seeded"].append(rel)
            if not dry_run:
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dest)
            continue
        local = _located(root, rel)
        installed.add(local)
        dest = root / local
        if not dest.exists():
            report["added"].append(local)
        elif _digest(dest) != _digest(src):
            report["replaced"].append(local)
            if not dry_run:
                save(local)
        else:
            continue
        if not dry_run:
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dest)

    for rel in sorted((_record(root) or set()) - installed):
        if layer(rel) != "core" or not (root / rel).exists():
            continue
        report["removed"].append(rel)
        if not dry_run:
            save(rel)
            (root / rel).unlink()

    if not dry_run:
        record = root / RECORD
        record.parent.mkdir(parents=True, exist_ok=True)
        seeds = sorted(r for r in shipped if layer(r) == "user")
        record.write_text(json.dumps({"applied": datetime.now().isoformat(timespec="seconds"),
                                      "files": sorted(installed), "seeds": seeds}, indent=1),
                          encoding="utf-8")
        report["backup"] = backup.relative_to(root).as_posix() if backup.exists() else None
    return report
