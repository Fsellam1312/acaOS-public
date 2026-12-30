"""Canonical paths of the acaOS.

No script recomputes a reference path by hand: it asks here. When a canonical
file moves, it moves in exactly one place.
"""

import os
from pathlib import Path


def _root():
    """Project root.

    lib/acaos/paths.py -> lib/acaos -> lib -> root. The ACAOS_ROOT variable
    lets the tests work on a copy.
    """
    override = os.environ.get("ACAOS_ROOT")
    if override:
        return Path(override).resolve()
    return Path(__file__).resolve().parents[2]


ROOT = _root()

# --- Skills: installed ones are loaded, the catalog waits --------------------
# Claude Code only loads .claude/skills/. Goal packs a user does not need sit
# in .claude/skills-catalog/ until onboarding (or scripts/skills.py) installs
# them. Where the folder is decides whether a skill is installed: no second
# list says so.
SKILLS = ROOT / ".claude" / "skills"
CATALOG = ROOT / ".claude" / "skills-catalog"


def skill_installed(name):
    """True when the skill is in .claude/skills/, the folder Claude loads."""
    return (SKILLS / name / "SKILL.md").exists()


def skill_dir(name):
    """Folder of a skill: installed first, then the catalog.

    A path that must exist whether or not the pack is installed (its
    references, read by shared scripts) asks here rather than hard-coding
    .claude/skills/. Neither present: the installed location, so error
    messages name where the skill is expected.
    """
    if (SKILLS / name).is_dir():
        return SKILLS / name
    if (CATALOG / name).is_dir():
        return CATALOG / name
    return SKILLS / name


# --- Knowledge (acaBrain): what is true, not what is in progress -------------
VAULT = ROOT / "acaBrain"
DOCTRINE = VAULT / "00-DOCTRINE.md"

# --- Rules and framing -------------------------------------------------------
BUSINESS = ROOT / "context" / "my-business.md"
VOICE = ROOT / "context" / "my-voice.md"
# How the user likes to be treated, learned and correctable (lib/acaos/comfort.py)
COMFORT = ROOT / "context" / "comfort.yaml"
OBJECTIVES = ROOT / "config" / "objectives.yaml"
PREFERENCES = ROOT / "config" / "preferences.yaml"
SPACES = ROOT / "config" / "spaces.yaml"
COHERENCE = ROOT / "config" / "coherence-supports.yaml"

# --- Operational data: what changes ------------------------------------------
DATA = ROOT / "data"
# The tracking registries (who was approached, when, what follows): one
# generic registry, read by tracking.py, the metrics, the actions and the
# monitoring. A new registry is declared here, nowhere else.
TRACKING = DATA / "tracking.json"
TRACKING_REGISTRIES = {"tracking": TRACKING}
TASKS_DB = DATA / "tasks.db"
RUNS = DATA / "runs.json"
NOTIFICATIONS = DATA / "notifications.jsonl"
# What the OS asked the user and when: the routine offer, the feedback moments
ASKS = DATA / "asks.json"
# The welcome so far (hello-baby --save): answers given, step reached
ONBOARDING = DATA / "onboarding.json"
AUTOMATIONS = ROOT / "config" / "automations.yaml"

# --- Generated views: never edited by hand -----------------------------------
GENERATED = DATA / "generated"

# --- Memory ------------------------------------------------------------------
MEMORY = ROOT / "memory"
MEMORY_INDEX = MEMORY / "MEMORY.md"
LOGS = MEMORY / "logs"
DECISIONS = MEMORY / "decisions.md"

# --- Backups -----------------------------------------------------------------
BACKUPS = ROOT / ".backups"


def rel(path):
    """Path relative to the root, for readable messages."""
    try:
        return str(Path(path).resolve().relative_to(ROOT)).replace("\\", "/")
    except (ValueError, OSError):
        return str(path)
