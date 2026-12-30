#!/usr/bin/env python
"""Health check of the acaOS.

One check per section, each returning a list of anomalies:

  rules         a retired rule that came back outside its correction story
  references    a cited path that no longer exists
  skills        a skill definition that cannot load, or an absent script
  vault         the Obsidian vault: MOC coverage and dead [[links]]
  data          identities, identifiers, statuses, dates, outcomes
  objectives    every KPI points at an existing source and computes
  views         a generated file still matches its source
  automations   the real execution state of config/automations.yaml
  coherence     every public support displays the authoritative value

Exit code 1 when at least one error (a warning or a pending decision does not
block). Use --section to run one section only.
"""

import argparse
import io
import json
import re
import subprocess
import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "lib"))
from acaos import metrics as metrics_lib  # noqa: E402
from acaos import model, packs, paths, runs, store  # noqa: E402
import yaml  # noqa: E402  (after acaos: it switches to the recorded Python first)

# Retired rules. Every pattern was a real rule of the OS, corrected on
# 2026-09-11. Seeing them come back is the sign that a copy survived
# somewhere. Patterns match French and English: the OS speaks the user's
# language, so a retired rule may resurface in either.
RETIRED_RULES = [
    {
        "key": "old-audit-scale",
        "pattern": r"(m[ée]moire\s+30\s*[·,]\s*process\s+35"
                   r"|note\s*/\s*100\s+avant\s+et\s+apr[èe]s"
                   r"|renote\s+l'OS\s+sur\s+100"
                   r"|re-?grade\s+the\s+OS\s+out\s+of\s+100)",
        "what": "the audit graded itself before and after its fixes on 3 axes; "
                "replaced on 2026-09-19 by 6 axes graded on proofs, before fixes",
        "fix": "point to the scale of config/prompts/audit-os.md",
    },
    {
        "key": "old-family-names",
        "pattern": r"(hunt\s*[,|/]\s*practice\s*[,|/]\s*build\s*[,|/]\s*run"
                   r"|practice\s*[,|/]\s*hunt\s*[,|/]\s*build\s*[,|/]\s*run"
                   r"|`practice`\s*,?\s*`run`)",
        "what": "the loop families hunt, practice, build, run were renamed on "
                "2026-09-27: the four verbs are hunt, train, build, grow",
        "fix": "point to lib/acaos/packs.py",
    },
    {
        "key": "em-dash-everywhere",
        "pattern": r"(em[\s-]?dash[^\n]{0,60}(?:banned|forbidden)\**\s+everywhere"
                   r"|em[\s-]?dash[^\n]{0,40}completely\s+banned[^\n]{0,40}every\s+output)",
        "what": "the em-dash ban covering everything the OS writes was narrowed on "
                "2026-09-27 to the texts it produces for the outside world",
        "fix": "point to .claude/rules/output-style.md",
    },
    {
        "key": "difficulty-as-push",
        "pattern": r"how\s+hard\s+(?:should\s+)?the\s+OS\s+push",
        "what": "difficulty sets volume, tone and pedagogy since 2026-09-28 (foundations "
                "D4), not how hard the OS pushes",
        "fix": "point to the five levels of context/os-voice.md",
    },
    {
        "key": "routines-installed-by-default",
        "pattern": r"routines_claude\.py\s+install\s*(?:`|$|\))",
        "what": "routines are installed only by name, after the user's yes, since "
                "2026-09-28 (beta feedback)",
        "fix": "python scripts/routines_claude.py install <the routines the user said yes to>",
    },
    {
        "key": "skill-acquisition-rule",
        "pattern": r"rules/skill-acquisition\.md",
        "what": "the skill-acquisition rule became the artiste-voleur skill on 2026-09-28",
        "fix": "point to the artiste-voleur skill (.claude/skills/artiste-voleur/SKILL.md)",
    },
    {
        "key": "welcome-saved-at-the-end",
        "pattern": r"(?:They|are|is)\s+written\s+in\s+Phase\s+6",
        "what": "the welcome saves every answer the moment it is given since 2026-09-28 "
                "(a user test: the language and level were lost with the window)",
        "fix": "python .claude/skills/hello-baby/scripts/hello_baby.py --save '<answer>' --step <phase>",
    },
]

# Files where these patterns are expected: they tell the correction story,
# they do not contradict it. A historical trace is not a rule in force.
EXEMPTS = {
    "memory/logs",
    "scripts/healthcheck.py",
    "docs/SOURCES-OF-TRUTH.md",
    "memory/MEMORY.md",
    "context/my-business.md",
    "context/my-voice.md",
    ".backups",
    ".tmp",
}

TEXT_EXTENSIONS = (".md", ".yaml", ".yml")
IGNORES = ("node_modules", "__pycache__", ".venv", ".acaos", ".ui-review", ".ui-backups", ".backups",           ".tmp", ".obsidian", ".git", "desktop/out")
# The Windows ZIP ships Python, Node and Electron as
# published under runtime/ at the root. Their docs cite their own repo's tree,
# not the acaOS one: not acaOS content, so not read. Root only, by prefix.
EMBEDDED_RUNTIMES = "runtime/"


def _text_files():
    for path in paths.ROOT.rglob("*"):
        if not path.is_file() or path.suffix.lower() not in TEXT_EXTENSIONS:
            continue
        rel = paths.rel(path)
        if any(part in rel for part in IGNORES) or rel.startswith(EMBEDDED_RUNTIMES):
            continue
        yield path, rel


def _installed_form(rel):
    """A parked pack file read as if installed: exemptions and rules name
    packs at their installed place, and parking must not change the verdict."""
    prefix = ".claude/skills-catalog/"
    return ".claude/skills/" + rel[len(prefix):] if rel.startswith(prefix) else rel


def _exempt(rel):
    rel = _installed_form(rel)
    return any(rel.startswith(e) for e in EXEMPTS)


def anomaly(section, where, what, fix, severity="error"):
    return {"section": section, "where": where, "what": what, "fix": fix, "severity": severity}


# --------------------------------------------------------------------- sections

def check_rules():
    """A retired rule reappearing somewhere other than in its correction story."""
    found = []
    for path, rel in _text_files():
        if _exempt(rel):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for rule in RETIRED_RULES:
            for match in re.finditer(rule["pattern"], text, re.I):
                line = text[:match.start()].count("\n") + 1
                found.append(anomaly(
                    "rules", "{}:{}".format(rel, line),
                    "{} (\u00ab {} \u00bb)".format(rule["what"],
                                                  match.group(0).strip()[:60]),
                    rule["fix"]))
    return found


# A path that contains a template designates no real file: YYYY-MM-DD,
# {name}, <ref>, YYYY. Reporting them would drown the real broken references.
TEMPLATE = re.compile(r"[{}<>*]|YYYY|AAAA|MM-DD|MM-JJ")


# Files whose cited paths tell the past: a journal describes the state of the
# day it was written. Looking for living references there would produce noise
# with no possible action.
OUT_OF_REFERENCES = ("memory/logs/",
                     # Frozen byte for byte: its
                     # wiki path names the template's example space, retired at
                     # onboarding (2026-11-29); the file cannot follow.
                     ".claude/skills/research/SKILL.md",
                     # Dated briefs and reports: they describe the OS as it
                     # was that day, like a journal (retired skills since).
                     "docs/BRIEF-CORRECTIONS-", "docs/CORRECTION-REPORTS-",
                     # Documentation imported from a third-party repo (Omarchy,
                     # for the cockpit redesign): its paths designate that
                     # repo's tree, not the acaOS one. Looking there produces
                     # broken references that are not broken.
                     "desktop/references/",
                     # Archive: describes the OS as it was when archived,
                     # including paths retired since. Same reason as the dated
                     # briefs above.
                     "_archive/",
                     # Agent session files (plans, handoffs): a plan cites
                     # paths that will exist only once it is executed, then
                     # describes them as they were. Neither present nor past:
                     # looking for living references there is noise.
                     ".zcode/")

# Files absent by construction: they exist only once the user creates them,
# and their absence is normal. The three data/ paths belong to layer 3
# (mem0 + Pinecone), disabled by default: they appear only once that layer
# is wired.
OPTIONAL = {".claude/settings.local.json",
            "data/auto_capture.log", "data/mem0_history.db", "data/capture_markers",
            # Created on first use; a fresh install legitimately has none yet.
            "data/tasks.db", "data/notifications.jsonl",
            # Written by the first automation run, and gitignored: a fresh
            # clone never has it, and warning about it greeted every new user.
            "data/runs.json",
            # Written the first time the OS learns or asks something
            # (lib/acaos/comfort.py, lib/acaos/asks.py); absent means defaults.
            "context/comfort.yaml", "data/asks.json", "context/status-lines.yaml",
            # The draft of the welcome, written at its first answer.
            "data/onboarding.json"}


def _exists(citing_rel, target):
    """A cited path may be relative to the root, to the file, or to its skill.

    SKILL.md files write `scripts/build_cv.py` talking about their own folder.
    Looking only from the root would invent broken references where all is
    well.
    """
    if target in OPTIONAL:
        return True
    bases = [paths.ROOT, (paths.ROOT / citing_rel).parent]
    parts = Path(citing_rel).parts
    if len(parts) >= 3 and parts[0] == ".claude" and parts[1] in ("skills", "skills-catalog"):
        bases.append(paths.skill_dir(parts[2]))
    if any((base / target).exists() for base in bases):
        return True
    # A goal pack parked in the catalog (not installed for this user) is still
    # there: a file citing it at its installed place is not broken.
    prefix = ".claude/skills/"
    if target.startswith(prefix):
        return (paths.CATALOG / target[len(prefix):]).exists()
    return False


def check_references():
    """A file cites a project path that no longer exists."""
    found = []
    pattern = re.compile(r"`((?:acaBrain|context|config|data|docs|scripts|lib|memory|tests|"
                         r"references|assets|\.claude)/[^`\s]+?)`")
    for path, rel in _text_files():
        if any(rel.startswith(prefix) for prefix in OUT_OF_REFERENCES):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for match in pattern.finditer(text):
            target = match.group(1).rstrip("/.,;:")
            if TEMPLATE.search(target) or _exists(rel, target):
                continue
            line = text[:match.start()].count("\n") + 1
            # An artifact produced at runtime may legitimately not exist yet:
            # a warning, not a broken reference.
            artifact = target.startswith("data/") or target.endswith((".log", ".db"))
            found.append(anomaly(
                "references", "{}:{}".format(rel, line),
                "cited path but absent: " + target,
                "fix the path, or create the expected file",
                "warning" if artifact else "error"))
    return found


NOT_IMPLEMENTED_MARKERS = ("not implemented", "aspirational")


def check_skills():
    """A skill definition must be loadable and its commands runnable.

    Fixed on 2026-09-12: a skill's frontmatter was invalid YAML (a ':' followed
    by a space in an unprotected value broke the parser), and nothing detected
    it before a user tried to load the skill. A voluntarily incomplete skill
    (marked as such in its own SKILL.md) is not reported for its absent
    scripts: it already said so itself, that is not a regression.
    """
    found = []
    # Parked packs are checked too: installing one must not reveal a broken
    # definition.
    folders = [d for d in (paths.SKILLS, paths.CATALOG) if d.exists()]
    if not folders:
        return found
    command_pattern = re.compile(r"^\s*python3?\s+(\S+\.py)", re.MULTILINE)

    for skill_dir in sorted(p for d in folders for p in d.iterdir() if p.is_dir()):
        file = skill_dir / "SKILL.md"
        if not file.exists():
            continue
        rel = paths.rel(file)
        text = file.read_text(encoding="utf-8", errors="replace")

        if not text.startswith("---\n"):
            found.append(anomaly("skills", rel,
                                 "no YAML frontmatter at the top of the file",
                                 "add a --- name/description --- block at the top"))
            continue
        end = text.find("\n---\n", 4)
        if end == -1:
            found.append(anomaly("skills", rel, "YAML frontmatter not closed",
                                 "add the closing --- line"))
            continue
        try:
            frontmatter = yaml.safe_load(text[4:end]) or {}
        except yaml.YAMLError as exc:
            found.append(anomaly(
                "skills", rel, "invalid YAML frontmatter: {}".format(exc),
                "protect with quotes any value containing ': ' (colon followed by a space)"))
            continue

        if not frontmatter.get("name"):
            found.append(anomaly("skills", rel, "field 'name' missing from the frontmatter",
                                 "add name: " + skill_dir.name))
        elif frontmatter["name"] != skill_dir.name:
            found.append(anomaly(
                "skills", rel,
                "name: {} does not match the folder {}".format(frontmatter["name"], skill_dir.name),
                "align the declared name with the folder name", "warning"))
        if not (frontmatter.get("description") or "").strip():
            found.append(anomaly("skills", rel, "field 'description' missing or empty",
                                 "add a description usable for routing"))

        description = str(frontmatter.get("description") or "").lower()
        body = text[end + 5:]
        not_implemented = (any(m in description for m in NOT_IMPLEMENTED_MARKERS)
                           or any(m in body[:600].lower() for m in NOT_IMPLEMENTED_MARKERS))
        if not_implemented:
            continue

        for m in command_pattern.finditer(body):
            script = m.group(1)
            if script.startswith(("http:", "https:")):
                continue
            # An example template written in UPPERCASE (SKILL_NAME,
            # script_name is never the case: our real scripts are all
            # lowercase) describes a future creation, not a command to check.
            if re.search(r"[A-Z]", script):
                continue
            if not _exists(rel, script):
                found.append(anomaly(
                    "skills", rel,
                    "documented command but absent script: " + script,
                    "fix the path, create the script, or mark the skill "
                    "as not implemented in its description"))
    found.extend(_check_archived_skills_cited())
    return found


# Files where a named skill is understood as an active skill: a configuration,
# a vault page saying "the skill that applies this concept", the definition of
# an active skill. Out of this check: the documentation (docs/, README), which
# tells the archiving itself; .claude/skills-archive/, which holds the
# archived skills; skill-creator's references, which cite skill names as
# template examples.
def _file_cites_active_skills(rel):
    path = _installed_form(str(rel).replace("\\", "/"))
    if path.startswith(".claude/skills-archive/"):
        return False
    if path.startswith(".claude/skills/skill-creator/"):
        return False
    if path.startswith((".claude/skills/", "config/", "acaBrain/")):
        return True
    return False


def _check_archived_skills_cited():
    """An archived skill cited as active is a promise that no longer holds.

    Finding of 2026-09-20: the concepts wiki attributed [[social networks]] to
    `content-pipeline`, archived the day before. Nothing reported it.
    """
    archive = paths.ROOT / ".claude" / "skills-archive"
    if not archive.exists():
        return []
    names = sorted(p.name for p in archive.iterdir() if p.is_dir())
    if not names:
        return []
    found = []
    for path, rel in _text_files():
        if not _file_cites_active_skills(rel):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for name in names:
            for match in re.finditer(re.escape(name), text):
                line = text[:match.start()].count("\n") + 1
                # "archived on ...", "skills-archive/": the citation itself
                # says the skill no longer runs, it is accurate.
                neighborhood = text[max(0, match.start() - 200):
                                    match.end() + 200].lower()
                if "archiv" in neighborhood:
                    continue
                found.append(anomaly(
                    "skills", "{}:{}".format(rel, line),
                    "cites the skill \u00ab {} \u00bb, archived on 2026-09-19".format(name),
                    "say it is archived, or point to the skill that took over",
                    "warning"))
                break
    return found


# 00-DOCTRINE.md shows how to write a link: its targets are syntax examples,
# not documents. Reporting them would make permanent noise.
LINK_EXAMPLES = {"...", "^", "concept", "file.csv", "file.pdf"}


def _links_without_target(vault):
    """A [[link]] of the vault designating no file.

    Finding of 2026-09-21: [[PO2603-10463.pdf]] pointed nowhere since
    2026-09-13 and it took three audits to see it, the second even declaring
    it wrongly fixed (case-sensitive search). A dead link breaks nothing right
    away: it makes you believe in an attachment that does not exist.
    """
    names = set()
    for path in vault.rglob("*"):
        if path.is_file():
            names.add(path.name)
            names.add(path.stem)
    dead = []
    for page in sorted(vault.rglob("*.md")):
        if page.name == "00-DOCTRINE.md" or ".obsidian" in paths.rel(page):
            continue
        text = page.read_text(encoding="utf-8", errors="replace")
        for link in re.findall(r"\[\[([^\]|#]+)", text):
            target = link.strip()
            if not target or target in LINK_EXAMPLES or target in names:
                continue
            dead.append(anomaly(
                "vault", paths.rel(page), "link without target: [[{}]]".format(target),
                "put the expected file into the vault, or remove the link "
                "keeping the information as text", "warning"))
    return dead


def check_vault():
    """Every file of the vault must be reachable from a MOC (doctrine, rule 4).

    And the reverse: every link of the vault must designate a file that
    exists.
    """
    vault = paths.VAULT
    if not vault.exists():
        return []
    targets = set()
    for moc in vault.rglob("_MOC-*.md"):
        for link in re.findall(r"\[\[([^\]|#]+)", moc.read_text(encoding="utf-8", errors="replace")):
            targets.add(link.strip())
            targets.add(Path(link.strip()).stem)
    orphans = []
    for path in vault.rglob("*"):
        if not path.is_file():
            continue
        rel = paths.rel(path)
        if ".obsidian" in rel or path.name.startswith("_MOC-") \
                or path.name == "00-DOCTRINE.md":
            continue
        # Timestamped backups taken by the scripts: artifacts, not documents
        # to index. The convention is described in the MOC concerned.
        if ".bak-" in path.name:
            continue
        if path.name in targets or path.stem in targets:
            continue
        orphans.append(rel)
    output = [anomaly("vault", rel, "file cited by no MOC",
                      "add it to the MOC of its category", "warning")
              for rel in sorted(orphans)[:25]]
    if len(orphans) > 25:
        output.append(anomaly("vault", "acaBrain/",
                              "{} more orphan files".format(len(orphans) - 25),
                              "run the coverage check of 00-DOCTRINE.md",
                              "warning"))
    return output + _links_without_target(vault)


def _example_objectives():
    """The ids of the objectives the template marks `example: true`."""
    try:
        doc = yaml.safe_load(paths.OBJECTIVES.read_text(encoding="utf-8")) or {}
    except (OSError, yaml.YAMLError):
        return set()
    return {str(o.get("id")) for o in doc.get("objectives") or []
            if isinstance(o, dict) and o.get("example") is True}


def _identity_fix(example):
    """The repair text for an identity that is not one of the spaces.

    Template example data left after onboarding (a tracking id starting with
    "example-", an objective marked `example: true`) is retired, not re-tagged
    by hand. A space name never makes a record an example.
    """
    if example:
        return ("template example data: python "
                ".claude/skills/hello-baby/scripts/hello_baby.py --retire-examples")
    return "fill in " + model.identities_hint()


def check_data():
    """Identities, identifiers, statuses, dates, outcomes."""
    found = []
    for tracking_file in paths.TRACKING_REGISTRIES.values():
        if tracking_file.exists():
            found += _check_tracking(tracking_file)
    if paths.TASKS_DB.exists():
        found += _check_tasks()
    return found


def _check_tracking(tracking_file):
    found = []
    for entry in store.load(tracking_file).get("entries", []):
        where = "{}[{}]".format(paths.rel(tracking_file), entry.get("id", "?"))
        if not model.valid_id(entry.get("id")):
            found.append(anomaly("data", where, "non-conforming identifier",
                                 "lowercase, hyphens, 3 to 64 characters"))
        if model.normalize_identity(entry.get("identity")) == model.UNASSIGNED:
            found.append(anomaly("data", where, "identity not settled",
                                 _identity_fix(str(entry.get("id", "")).startswith("example-"))))
        if entry.get("status") not in model.TRACKING_STATUSES:
            found.append(anomaly("data", where,
                                 "unknown status: " + str(entry.get("status")),
                                 "allowed statuses: " + ", ".join(model.TRACKING_STATUSES)))
        if entry.get("certainty") not in model.CERTAINTIES:
            found.append(anomaly("data", where, "missing certainty level",
                                 "confirmed, probable or to_verify"))
    return found


def _check_tasks():
    found = []
    import sqlite3
    conn = sqlite3.connect(str(paths.TASKS_DB))
    try:
        columns = {r[1] for r in conn.execute("PRAGMA table_info(tasks)")}
        if "identity" not in columns:
            found.append(anomaly("data", "data/tasks.db",
                                 "identity column missing",
                                 "run task_db.py list, the migration is automatic"))
        else:
            orphans = conn.execute(
                "SELECT COUNT(*) FROM tasks WHERE status NOT IN ('deleted','completed') "
                "AND (identity IS NULL OR identity = '')").fetchone()[0]
            if orphans:
                found.append(anomaly(
                    "data", "data/tasks.db",
                    "{} task(s) without a settled identity".format(orphans),
                    "task_db.py update --id <id> --identity " + "|".join(model.TASK_IDENTITIES)))
    finally:
        conn.close()
    return found


def check_objectives():
    """Every KPI must point at a source that exists and compute."""
    found = []
    result = metrics_lib.compute()
    period = result["period"]
    if result["objectives"] and not (period.get("start") and period.get("end")):
        found.append(anomaly("objectives", "config/objectives.yaml",
                             "incomplete period",
                             "fill in start and end"))
    examples = _example_objectives()
    for objective in result["objectives"]:
        if objective["identity"] == model.UNASSIGNED:
            found.append(anomaly("objectives", objective["id"], "identity not settled",
                                 _identity_fix(objective["id"] in examples)))
        if objective.get("period_over"):
            found.append(anomaly(
                "objectives", objective["id"],
                "period ended on {}".format(objective["period"].get("end")),
                "renew the period (global or objective-specific) in config/objectives.yaml",
                "decision"))
        deadline = objective.get("deadline")
        if deadline and deadline.get("status") == "to_decide":
            found.append(anomaly(
                "objectives", objective["id"],
                "own deadline not arbitrated: " + str(deadline.get("note", "")).strip(),
                "have the user settle which deadline is authoritative",
                "decision"))
        for kpi in objective["kpis"]:
            where = "{} / {}".format(objective["id"], kpi["key"])
            if kpi["source"] != "manual" and not kpi["measured"]:
                found.append(anomaly("objectives", where,
                                     "source declared but not measurable: " + str(kpi["note"]),
                                     "create the source, or move the KPI back to manual"))
            if kpi["target"] is not None and kpi["target_status"] == "to_confirm":
                found.append(anomaly(
                    "objectives", where,
                    "target of {} still \u00ab to confirm \u00bb".format(kpi["target"]),
                    "have the user settle it, or leave it displayed as non-committal",
                    "decision"))
        goal = objective.get("final_goal")
        if goal and goal.get("target") is not None and goal.get("target_status") == "to_confirm":
            found.append(anomaly(
                "objectives", "{} / final_goal".format(objective["id"]),
                "final goal of {} still \u00ab to confirm \u00bb".format(goal["target"]),
                "have the user settle it, or leave it displayed as non-committal",
                "decision"))
    return found + check_goal_tree()


def check_goal_tree():
    """The goal tree: one id per node, a real verb on each leaf, verbs on the
    sub-goals rather than on a goal that has some."""
    found, seen = [], set()
    doc = yaml.safe_load(paths.OBJECTIVES.read_text(encoding="utf-8")) \
        if paths.OBJECTIVES.exists() else {}
    for o in (doc or {}).get("objectives") or []:
        if not isinstance(o, dict):
            continue
        subgoals = [s for s in o.get("subgoals") or [] if isinstance(s, dict)]
        nodes = [o] + subgoals
        level = (o.get("autonomy") or {}).get("level") if isinstance(o.get("autonomy"), dict) else None
        if o.get("sensitive") is True and level not in (None, 1):
            found.append(anomaly(
                "objectives", str(o.get("id")),
                "sensitive goal set to autonomy {}: it runs at 1 (prepare) anyway".format(level),
                "python scripts/autonomy.py set {} --level 1".format(o.get("id")), "warning"))
        if subgoals and o.get("family"):
            found.append(anomaly(
                "objectives", str(o.get("id")),
                "a goal with sub-goals carries a verb of its own: it never loops",
                "move the verb onto the sub-goals that need it"))
        for node in nodes:
            nid = str(node.get("id"))
            if nid in seen:
                found.append(anomaly("objectives", nid, "id used twice in the goal tree",
                                     "give each goal and sub-goal its own id"))
            seen.add(nid)
            name = node.get("family")
            if name is None:
                continue
            if name in packs.RETIRED_FAMILIES:
                found.append(anomaly(
                    "objectives", nid,
                    "retired family name « {} » (now {})".format(
                        name, packs.RETIRED_FAMILIES[name]),
                    "python scripts/loops.py migrate-families", "warning"))
            elif packs.family(name) is None:
                found.append(anomaly(
                    "objectives", nid, "unknown family « {} »".format(name),
                    "use one of the four verbs: " + ", ".join(packs.FAMILIES)))
    return found


def check_agents():
    """Every agent gets the instructions, and the generated agent files match
    their sources (lib/acaos/agents.py)."""
    from acaos import agents
    found = [anomaly("agents", "AGENTS.md / CLAUDE.md", gap,
                     "restore the file, or put `@AGENTS.md` on its own line in CLAUDE.md")
             for gap in agents.instruction_gaps()]
    found += [anomaly("agents", rel, "generated file out of step with its source",
                      "python scripts/agents.py render")
              for rel in agents.render(check=True)]
    return found


def _same_interpreter(program, recorded):
    """A task runs acaOS's interpreter when it names the same venv (or, with
    no venv, the same file): a venv's python links to its base."""
    from acaos import interpreter
    env = interpreter.venv_of(recorded)
    if env is not None:
        mine = interpreter.venv_of(program)
        return mine is not None and interpreter.same(mine, env)
    return interpreter.same(program, recorded)


def _other_install(program):
    """The acaOS folder a task's interpreter belongs to, when it is another
    install: task names are shared by the whole machine, so a test copy sees
    the tasks of the user's real install (2026-09-28)."""
    from acaos import interpreter
    env = interpreter.venv_of(program) if program else None
    root = env.parent if env is not None else None
    if root is None or not (root / "AGENTS.md").exists() or not (root / ".acaos").is_dir():
        return None
    return None if interpreter.same(root, paths.ROOT) else root


def check_environment():
    """acaOS runs on what it declares (2026-09-27): its own interpreter, the
    packages its requirements list, and scheduled tasks that point at that
    interpreter. Found at a beta tester's: another agent's Python first on
    the PATH ran acaOS, its tasks and imports nobody had declared."""
    from acaos import agents, environment, scheduler
    found = []
    state = environment.interpreter_state()
    fix_install = "run the installer again (install.ps1 on Windows, bash install.sh elsewhere)"
    if state["recorded"] is None:
        found.append(anomaly("environment", ".acaos/python-path",
                             "no interpreter recorded: acaOS runs on whatever python the PATH finds",
                             fix_install, "warning"))
    elif not state["exists"]:
        found.append(anomaly("environment", ".acaos/python-path",
                             "the recorded interpreter is gone: " + state["recorded"], fix_install))
    else:
        if not state["same"]:
            found.append(anomaly("environment", state["running"],
                                 "running on {}, not on the recorded {}".format(
                                     state["running"], state["recorded"]), fix_install))
        if not state["own_venv"]:
            found.append(anomaly("environment", state["recorded"],
                                 "the recorded interpreter is not acaOS's own .venv: another "
                                 "tool can change or remove it under acaOS", fix_install, "warning"))
    for module, where in environment.undeclared().items():
        found.append(anomaly("environment", ", ".join(where[:3]),
                             "import `{}` declared in no requirements file: it works only if "
                             "something else installed it".format(module),
                             "add its package to requirements.txt (or requirements-optional.txt)"))
    gaps = environment.missing()
    for dist in gaps["required"]:
        found.append(anomaly("environment", "requirements.txt",
                             "required package {} is not installed in {}".format(dist, state["running"]),
                             fix_install))
    for dist, users in gaps["optional"]:
        found.append(anomaly("environment", ", ".join(users[:3]),
                             "optional package {} is not installed: this skill will not work fully".format(dist),
                             "python -m pip install {} (from requirements-optional.txt)".format(dist),
                             "info"))
    if state["exists"]:
        for task in scheduler.acaos_tasks():
            if task["program"] and _same_interpreter(task["program"], state["recorded"]):
                continue
            other = _other_install(task["program"])
            if other is not None:
                found.append(anomaly("environment", "scheduled task " + str(task["name"]),
                                     "belongs to the acaOS install at {}".format(other),
                                     "nothing to do here: that install manages it", "info"))
            else:
                found.append(anomaly("environment", "scheduled task " + str(task["name"]),
                                     "runs {}, not acaOS's interpreter".format(task["program"]),
                                     "python scripts/routines_claude.py install <routine> (and daily_routine.py "
                                     "install --time HH:MM), or remove the task if it is obsolete"))
    for agent in agents.detect(verify=True):
        if not agent["answers"]:
            found.append(anomaly("environment", agent["path"],
                                 "{} is found first on the PATH but does not run".format(agent["label"]),
                                 "reinstall it, or remove the broken copy from the PATH", "warning"))
    return found


def check_views():
    """A generated file must match its source."""
    result = subprocess.run(
        [sys.executable, str(paths.ROOT / "scripts" / "render_views.py"), "--check"],
        capture_output=True, text=True, cwd=str(paths.ROOT))
    try:
        output = json.loads(result.stdout)
    except (ValueError, json.JSONDecodeError):
        return [anomaly("views", "scripts/render_views.py", "unreadable check",
                        (result.stderr or "")[:200])]
    return [anomaly("views", view["view"],
                    "the generated file no longer matches its source",
                    "python scripts/render_views.py")
            for view in output.get("views", []) if view["state"] != "up_to_date"]


def check_automations():
    found = []
    with io.open(paths.AUTOMATIONS, encoding="utf-8") as handle:
        config = yaml.safe_load(handle)
    for entry in config.get("automations", []):
        # The health check does not judge itself: its last result is precisely
        # what this run is recomputing.
        if entry["name"] == "os/healthcheck":
            continue
        run = runs.state(entry["name"], stale_after_hours=entry.get("stale_after_hours"))
        if run["state"] == "failure":
            found.append(anomaly(
                "automations", entry["name"],
                "last run failed: "
                + str((run.get("last_error") or {}).get("detail"))[:120],
                "run again: " + str(entry.get("command"))))
        elif run["state"] == "partial":
            found.append(anomaly(
                "automations", entry["name"],
                "last run partial: "
                + str((run.get("last_error") or {}).get("detail"))[:120],
                "check the failing sources, then run again if needed",
                "warning"))
        elif run.get("freshness") == "stale":
            found.append(anomaly(
                "automations", entry["name"],
                "last success past the freshness deadline ({}h)".format(
                    entry.get("stale_after_hours")),
                "run again: " + str(entry.get("command")), "warning"))
        elif (run["state"] == "unknown" and entry.get("routine") != "none"
                and entry.get("instrumented", True)):
            found.append(anomaly(
                "automations", entry["name"],
                "routine declared active but no run recorded",
                "run it once, or move routine to none", "warning"))
    return found


def _normalize(value):
    return re.sub(r"\s+", " ", str(value)).strip().replace(".", ",")


def _read(rel):
    path = paths.ROOT / rel
    if not path.exists():
        return None
    return io.open(path, encoding="utf-8").read()


def _check_captures(conf, conf_where):
    """The public profile captures exist, are dated, and are recent enough."""
    found = []
    delay = int(conf.get("recapture_days", 30))
    for rel in conf.get("captures", []):
        text = _read(rel)
        if text is None:
            found.append(anomaly("coherence", rel, "profile capture missing",
                                 "recapture the profile, or remove it from " + conf_where))
            continue
        m = re.search(r"^capture:\s*(\d{4}-\d{2}-\d{2})", text, re.M)
        if not m:
            found.append(anomaly("coherence", rel, "capture without date",
                                 "add `capture: YYYY-MM-DD` to the frontmatter",
                                 "warning"))
        elif (date.today() - date.fromisoformat(m.group(1))).days > delay:
            found.append(anomaly(
                "coherence", rel,
                "capture of {}, older than {} days".format(m.group(1), delay),
                "recapture the public profile to compare against today", "warning"))
    return found


def check_coherence():
    """Every public support must display the authoritative value
    (config/coherence-supports.yaml)."""
    found = []
    if not paths.COHERENCE.exists():
        return found
    conf = yaml.safe_load(io.open(paths.COHERENCE, encoding="utf-8")) or {}
    conf_where = paths.rel(paths.COHERENCE)

    found += _check_captures(conf, conf_where)

    letters = []
    for pattern in conf.get("globs", []):
        letters.extend(sorted(paths.ROOT.glob(pattern)))

    for val in conf.get("values", []):
        key = val["key"]
        label = val.get("label", key)
        expected = val.get("value")
        source_where = conf_where
        if val.get("source"):
            source_where = val["source"]["file"]
            text = _read(source_where)
            m = re.search(val["source"]["pattern"], text or "")
            if not m:
                found.append(anomaly(
                    "coherence", source_where,
                    "{}: reference value not found".format(label),
                    "fix the `source` pattern of " + key + " in " + conf_where))
                continue
            expected = m.group(1)

        displayed = {}
        for support in val.get("supports", []):
            targets = letters if support.get("globs") else [paths.ROOT / support["file"]]
            for path in targets:
                rel = paths.rel(path)
                text = _read(rel)
                found_values = [m.group(1) for m in re.finditer(support["pattern"], text or "")]
                if not found_values:
                    if not support.get("globs") and support.get("required", True):
                        found.append(anomaly(
                            "coherence", rel,
                            "{}: not found in this support".format(label),
                            "check the support, or fix its pattern in " + conf_where,
                            "warning"))
                    continue
                for value in found_values:
                    displayed.setdefault(_normalize(value), set()).add(rel)

        if val.get("status") == "to_settle" or expected is None:
            if displayed:
                detail = " ; ".join("{} ({})".format(v, ", ".join(sorted(f)))
                                    for v, f in sorted(displayed.items()))
                found.append(anomaly(
                    "coherence", key,
                    "{} to settle, displayed today: {}".format(label, detail),
                    "have the user settle it, then fill in `value` in " + conf_where,
                    "decision"))
            continue

        for value, files in sorted(displayed.items()):
            if value != _normalize(expected):
                found.append(anomaly(
                    "coherence", ", ".join(sorted(files)),
                    "{} displays {} while {} says {}".format(
                        label, value, source_where, expected),
                    "align the support with the authoritative value, or have the user "
                    "settle it if the source is what changed",
                    "decision"))
    return found


SECTIONS = {
    "rules": check_rules,
    "references": check_references,
    "skills": check_skills,
    "vault": check_vault,
    "data": check_data,
    "objectives": check_objectives,
    "views": check_views,
    "agents": check_agents,
    "environment": check_environment,
    "automations": check_automations,
    "coherence": check_coherence,
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--section", choices=sorted(SECTIONS), action="append")
    parser.add_argument("--format", choices=["json", "text"], default="json")
    parser.add_argument("--no-log", action="store_true",
                        help="do not journal this run into data/runs.json "
                             "(strictly read-only check)")
    args = parser.parse_args()

    to_run = args.section or list(SECTIONS)
    anomalies = []
    for name in to_run:
        try:
            anomalies.extend(SECTIONS[name]())
        except Exception as exc:                      # a broken check shows itself
            anomalies.append(anomaly(name, "scripts/healthcheck.py",
                                     "check in error: {}".format(exc),
                                     "fix the check itself"))

    errors = [a for a in anomalies if a["severity"] == "error"]
    warnings = [a for a in anomalies if a["severity"] == "warning"]
    decisions = [a for a in anomalies if a["severity"] == "decision"]
    # Information, not a problem: an optional package a skill could use.
    infos = [a for a in anomalies if a["severity"] == "info"]

    if not args.no_log:
        runs.record("os/healthcheck", "success" if not errors else "failure",
                    "{} errors, {} warnings, {} decisions".format(
                        len(errors), len(warnings), len(decisions)),
                    {"errors": len(errors), "warnings": len(warnings),
                     "decisions": len(decisions)})

    if args.format == "text":
        print("acaOS HEALTH CHECK")
        print("{} error(s), {} warning(s), {} pending decision(s)".format(
            len(errors), len(warnings), len(decisions)))
        for group, title in ((errors, "ERRORS"), (warnings, "WARNINGS"),
                             (decisions, "PENDING BUSINESS DECISIONS"),
                             (infos, "OPTIONAL, NOT INSTALLED (for information)")):
            if not group:
                continue
            print("\n" + title)
            for a in group[:40]:
                print("  [{}] {}\n      {}\n      -> {}".format(
                    a["section"], a["where"], a["what"], a["fix"]))
            if len(group) > 40:
                print("  ... {} more".format(len(group) - 40))
    else:
        print(json.dumps({
            "status": "success" if not errors else "error",
            "sections": to_run,
            "totals": {"errors": len(errors), "warnings": len(warnings),
                       "decisions": len(decisions)},
            "errors": errors, "warnings": warnings[:40],
            "decisions": decisions,
            "optional": infos,
        }, ensure_ascii=False, indent=2))
    return 1 if errors else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
