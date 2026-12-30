"""The coding agents acaOS runs on, and what each one can do (foundations of
2026-09-27, D9, D10, D12).

acaOS works with any agent that can work on a folder, on the user's own
subscription. Every such agent reads the same instructions: AGENTS.md, the
single source (an open format read by Codex, Cursor, Zcode and many more).
Claude Code reads it through the `@AGENTS.md` import at the top of CLAUDE.md,
the pattern its documentation recommends: a CLAUDE.md or CLAUDE.local.md
would otherwise stop it from reading AGENTS.md on its own.

This registry is the adapter layer: how to find each agent, what it reads,
how to run it without a window for a routine (None: the routine's reasoning
waits for the next session, D12), and whether its chat can live in the
cockpit (D15). A fact carries its source and the date it was checked; what
nobody checked yet says so. `status` is "documented" (read in the vendor's
docs) until someone runs acaOS on the agent for real, then "tested".

It also renders two generated files, each with its origin banner, that the
health check keeps in step with their sources:
  docs/COMPATIBILITY.md   <- this registry
  data/generated/SKILLS-INDEX.md  <- the SKILL.md of every installed skill,
                             for the agents that do not load skills by
                             themselves (user layer: it follows the packs
                             and skills this user has)
"""

import re
import shutil

from . import paths

AGENTS = [
    {
        "name": "claude-code", "label": "Claude Code",
        "commands": ["claude"],
        "reads": "CLAUDE.md, which imports AGENTS.md",
        "headless": ["claude", "-p", "{prompt}"],
        "guardrail_hooks": True,
        "cockpit_chat": "through the official ACP adapter: read in its source (sessions "
                        "listed and reopened per folder, subscription login), first live "
                        "run to confirm",
        # The command the cockpit starts to chat with the agent over ACP
        # (desktop/lib/acp.js), pinned: Node 22 or newer runs it.
        "acp": ["npx", "-y", "@agentclientprotocol/claude-agent-acp@0.93.0"],
        # ZIP-2, C(a): the Windows ZIP ships this adapter and all its
        # dependencies; there node runs
        # this file, never npx: no download, no silent fallback.
        "acp_zip": "runtime/acp/node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js",
        "free_tier": "no: Claude Code needs Pro or above",
        "status": "documented",
        "sources": [("https://code.claude.com/docs/en/memory", "2026-09-27"),
                    ("https://claude.com/pricing", "2026-09-27"),
                    ("https://www.npmjs.com/package/@agentclientprotocol/claude-agent-acp "
                     "(its source, v0.93.0: session/list, session/load, subscription login)",
                     "2026-10-25")],
    },
    {
        "name": "codex", "label": "OpenAI Codex CLI",
        "commands": ["codex"],
        "reads": "AGENTS.md",
        "headless": ["codex", "exec", "{prompt}"],
        "guardrail_hooks": False,
        "cockpit_chat": "through the codex-acp adapter (to test)",
        "acp": ["npx", "-y", "@agentclientprotocol/codex-acp@2.2.2"],
        "free_tier": "reported with ChatGPT Free (secondary sources, to confirm)",
        "status": "documented",
        "sources": [("https://developers.openai.com/codex/noninteractive", "2026-09-27"),
                    ("https://www.npmjs.com/package/@agentclientprotocol/codex-acp "
                     "(its source, v2.2.2: session/list, session/load, ChatGPT login)",
                     "2026-10-25")],
    },
    {
        "name": "zcode", "label": "ZCode (Z.ai)",
        "commands": ["zcode"],
        "reads": "AGENTS.md (CLAUDE.md only once, as a migration source)",
        "headless": None,
        "guardrail_hooks": False,
        "cockpit_chat": "not yet: no ACP adapter known; chat in ZCode, the cockpit tracks",
        "acp": None,
        "free_tier": "yes, reported by a beta tester",
        "status": "documented",
        "sources": [("https://zcode.z.ai/en/docs/agents", "2026-09-27")],
        "note": "Command name and headless flag not verified yet: routines wait "
                "for the next session until they are.",
    },
    {
        "name": "cursor", "label": "Cursor (editor and CLI)",
        "commands": ["agent", "cursor-agent"],
        "reads": "AGENTS.md (and CLAUDE.md)",
        "headless": ["agent", "-p", "{prompt}"],
        "guardrail_hooks": False,
        "cockpit_chat": "no: chat in the Cursor editor, the cockpit tracks",
        "acp": None,
        "free_tier": "to confirm",
        "status": "documented",
        "sources": [("https://cursor.com/docs/cli/headless", "2026-09-27")],
    },
    # J04, 1.10 (default Q-J04-5 a of 25/10): OpenCode is offered, its version
    # pinned; Grok is not offered before chantier 2. guardrail_hooks False for
    # both: the OpenCode guardrail plugin of E is not ported.
    {
        "name": "opencode",
        "label": "OpenCode",
        "commands": ["opencode"],
        "reads": "AGENTS.md",
        "headless": ["opencode", "run", "{prompt}"],
        "guardrail_hooks": False,
        "cockpit_chat": "through OpenCode's built-in ACP server (`opencode acp`), pinned; first live run to confirm",
        # Pinned version (ANALYSE-RUST v4.3, section 7.2 point 3): each upgrade
        # will go through a contract test of the plugin hooks (chantier 2).
        "acp": ["npx", "-y", "opencode-ai@1.19.3", "acp"],
        "free_tier": "to confirm",
        "status": "documented",
        "sources": [("https://opencode.ai/docs", "2026-10-02")],
    },
    {
        "name": "grok",
        "label": "Grok",
        "commands": ["grok"],
        "reads": "AGENTS.md (and CLAUDE.md)",
        "headless": ["grok", "-p", "{prompt}"],
        "guardrail_hooks": False,
        "cockpit_chat": "not offered in this version (chantier 2)",
        "acp": ["grok", "agent", "--no-leader", "stdio"],
        "offered": False,
        "free_tier": "to confirm",
        "status": "documented",
        "sources": [("https://docs.x.ai/build/cli/headless-scripting", "2026-10-19"),
                    ("https://docs.x.ai/build/cli/reference", "2026-10-19")],
    },
]

GENERATED_BANNER = ("<!-- GENERATED by scripts/agents.py render from {source}. "
                    "Do not edit: change the source and render again. -->\n\n")
COMPATIBILITY = "docs/COMPATIBILITY.md"
SKILLS_INDEX = "data/generated/SKILLS-INDEX.md"
CLAUDE_IMPORT = "@AGENTS.md"


def get(name):
    for agent in AGENTS:
        if agent["name"] == name:
            return agent
    raise KeyError("unknown agent: " + name)


def answers(path, timeout=15):
    """Whether a command really runs: `<path> --version` exits 0. A beta
    tester's PATH found first a claude.exe that was a 500-byte text file
    left by a half-finished npm install of another tool."""
    import subprocess
    try:
        r = subprocess.run([path, "--version"], capture_output=True, timeout=timeout)
    except (OSError, subprocess.SubprocessError):
        return False
    return r.returncode == 0


def detect(verify=False):
    """The agents whose command is on this machine's PATH; with verify=True,
    whether the one found first actually runs."""
    found = []
    for agent in AGENTS:
        path = next((shutil.which(c) for c in agent["commands"] if shutil.which(c)), None)
        if path:
            entry = {"name": agent["name"], "label": agent["label"], "path": path}
            if verify:
                entry["answers"] = answers(path)
            found.append(entry)
    return found


def headless(name, prompt):
    """The command that runs an agent without a window on a prompt, or None
    when the agent has no known headless mode."""
    template = get(name)["headless"]
    return [prompt if part == "{prompt}" else part for part in template] if template else None


# ZIP-1: the ACP adapters run
# on Node 22 or newer; this is checked, not only said. `why` starts with a
# code (node-missing, node-too-old, node-broken) that the cockpit words in the
# user's language (desktop/src/fennec/chat.js, agentWhy); the English rest is
# for the logs and the V1 page.
NODE_MIN = 22
NODE_NEEDED = "Node.js {} or newer is needed (https://nodejs.org)".format(NODE_MIN)
# ZIP-2, C(a): the code when the ZIP's own adapter is missing (chat.js words it).
ADAPTER_MISSING = "the chat component is missing from this folder: run acaOS-Setup.exe again"


def acp_command(agent):
    """(command, missing): the ACP command of `agent`. In the Windows ZIP
    (a runtime folder at the root) an agent with `acp_zip` runs node on the
    shipped file; `missing` is then the folder to name when that file is
    absent. Elsewhere the registry command, unchanged."""
    import os
    local = agent.get("acp_zip")
    if not local or not (paths.ROOT / "runtime").is_dir():
        return agent.get("acp"), None
    entry = paths.ROOT.joinpath(*local.split("/"))
    return ["node", str(entry)], (None if entry.is_file() else "runtime" + os.sep + "acp")


def node_check(launcher):
    """(version, None) when the node that runs `launcher` is NODE_MIN or newer,
    else (version or None, why). The node next to the launcher comes first,
    as npx.cmd does (%~dp0node.exe), then the one on PATH."""
    import os
    import subprocess
    from pathlib import Path
    folder = Path(launcher).parent
    node = next((str(p) for p in (folder / "node.exe", folder / "node") if p.is_file()), None)
    if os.name == "nt" and node is None:
        node = next((str(p) for p in (folder / "node.cmd",) if p.is_file()), None)
    node = node or shutil.which("node")
    if not node:
        return None, "node-missing: node: " + NODE_NEEDED
    try:
        r = subprocess.run([node, "--version"], capture_output=True, timeout=15)
    except (OSError, subprocess.SubprocessError) as error:
        return None, "node-broken: {}: {}".format(type(error).__name__, NODE_NEEDED)
    text = r.stdout.decode("utf-8", "replace").strip()
    m = re.fullmatch(r"v(\d+)\.\d+\.\d+", text)
    if r.returncode != 0 or not m:
        return None, "node-broken: exit {}: {}".format(r.returncode, NODE_NEEDED)
    if int(m.group(1)) < NODE_MIN:
        return text, "node-too-old: {}: {}".format(text, NODE_NEEDED)
    return text, None


def chat():
    """What the cockpit's chat can start (desktop/lib/acp.js): every agent with
    an ACP command, whether this machine can launch it, and the agent the
    user works with (config/preferences.yaml `agent`) selected first. The
    cockpit never names a command itself: this registry is the only source."""
    import yaml
    try:
        prefs = yaml.safe_load(paths.PREFERENCES.read_text(encoding="utf-8")) or {}
    except (OSError, ValueError):
        prefs = {}
    selected = prefs.get("agent") or "claude-code"
    rows = []
    for a in AGENTS:
        if not a.get("offered", True):
            continue
        command, missing = acp_command(a)
        launcher = shutil.which(command[0]) if command else None
        why, node = None, None
        if missing:
            launcher, why = None, "adapter-missing: {}: {}".format(missing, ADAPTER_MISSING)
        elif command and not launcher:
            why = "node-missing: {}: {}".format(command[0], NODE_NEEDED)
        elif launcher and command[0] in ("npx", "node"):
            node, why = node_check(launcher)
            if why:
                launcher = None
        elif not command:
            why = a["cockpit_chat"]
        rows.append({"name": a["name"], "label": a["label"], "command": command,
                     "launcher": launcher, "node": node,
                     "available": bool(launcher),
                     "why": why})
    names = [r["name"] for r in rows]
    # No silent switch to another engine (decisions of 11/10 and 13/10): a
    # choice the cockpit does not offer is kept and said, never replaced.
    # The cockpit words the sentence (i18n key chat.notOffered, fr and en):
    # Python only returns a code and the display name, never French text.
    offered = selected in names
    known = next((a for a in AGENTS if a["name"] == selected), None)
    notice = None if offered else {"code": "not-offered", "agent": selected,
                                   "label": known["label"] if known else selected}
    return {"selected": selected, "selected_offered": offered, "notice": notice, "agents": rows}


def _cell(text):
    return str(text).replace("|", "/")


def compatibility():
    lines = ["# Agent compatibility", "",
             "acaOS works with any coding agent that can work on a folder and reads",
             "`AGENTS.md`. The agents below are the ones whose behavior was checked in",
             "their documentation; **documented** means read in the docs, **tested**",
             "means someone ran acaOS on it for real. Everything else is honest about",
             "what is not checked yet.", "",
             "| Agent | Reads | Runs routines unattended | Guardrail hooks | Chat in the cockpit | Free tier | Status |",
             "|---|---|---|---|---|---|---|"]
    for a in AGENTS:
        unattended = "`{}`".format(" ".join(a["headless"])) if a["headless"] else "not yet"
        lines.append("| {} | {} | {} | {} | {} | {} | {} |".format(
            _cell(a["label"]), _cell(a["reads"]), _cell(unattended),
            "yes" if a["guardrail_hooks"] else "no", _cell(a["cockpit_chat"]),
            _cell(a["free_tier"]), a["status"]))
    lines += ["", "## Any other agent", "",
              "Open the acaOS folder in the agent (File, Open Folder, or start its",
              "command line inside the folder), then say \"hello baby\". If the agent",
              "reads `AGENTS.md` by itself, it has the instructions; otherwise tell it",
              "once: \"read AGENTS.md and follow it\". Routines that need reasoning",
              "wait for your next session when the agent cannot run unattended.", "",
              "## Sources", ""]
    for a in AGENTS:
        for url, day in a["sources"]:
            lines.append("- {}: {} (checked {})".format(a["label"], url, day))
        if a.get("note"):
            lines.append("- {}: {}".format(a["label"], a["note"]))
    return "\n".join(lines) + "\n"


FRONT = re.compile(r"\A---\s*\n(.*?)\n---", re.S)


def _frontmatter(text):
    import yaml
    m = FRONT.match(text)
    try:
        return (yaml.safe_load(m.group(1)) or {}) if m else {}
    except yaml.YAMLError:
        return {}


def skills_index():
    rows = []
    for skill in sorted(p for p in paths.SKILLS.glob("*/SKILL.md")):
        meta = _frontmatter(skill.read_text(encoding="utf-8"))
        if meta.get("disable-model-invocation"):
            continue
        desc = " ".join(str(meta.get("description", "")).split())
        rows.append("- **{}** (`.claude/skills/{}/SKILL.md`): {}".format(
            meta.get("name", skill.parent.name), skill.parent.name, desc))
    return ("# Skills index\n\n"
            "Before any task, find the skill that covers it here, then read its\n"
            "SKILL.md and follow it. Claude Code loads these by itself; other agents\n"
            "read this index.\n\n" + "\n".join(rows) + "\n")


def views():
    return {COMPATIBILITY: ("lib/acaos/agents.py", compatibility),
            SKILLS_INDEX: (".claude/skills/*/SKILL.md", skills_index)}


def _body(text):
    return text.split("-->\n\n", 1)[1] if text.startswith("<!-- GENERATED") else text


def render(check=False, only=None):
    """Write the generated files (or only some), or with check=True only list
    the stale ones."""
    stale = []
    for rel, (source, build) in views().items():
        if only is not None and rel not in only:
            continue
        path = paths.ROOT / rel
        body = build()
        current = path.read_text(encoding="utf-8") if path.exists() else None
        if current is not None and _body(current) == body:
            continue
        stale.append(rel)
        if not check:
            path.parent.mkdir(parents=True, exist_ok=True)
            # Explicit CRLF on every machine: the repository is CRLF (step 1.15).
            path.write_text(GENERATED_BANNER.format(source=source) + body, encoding="utf-8",
                            newline="\r\n")
    return stale


def instruction_gaps():
    """What would leave an agent without the instructions."""
    gaps = []
    if not (paths.ROOT / "AGENTS.md").exists():
        gaps.append("AGENTS.md is missing: no agent gets the instructions")
    claude = paths.ROOT / "CLAUDE.md"
    if not claude.exists() or not any(
            line.strip() == CLAUDE_IMPORT for line in claude.read_text(encoding="utf-8").splitlines()):
        gaps.append("CLAUDE.md does not import AGENTS.md on a line of its own "
                    "(`{}`): Claude Code would miss the instructions".format(CLAUDE_IMPORT))
    return gaps
