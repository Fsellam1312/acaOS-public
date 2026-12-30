# Setup: AI OS (Local Edition)

This guide gets you from zero to a working AI OS in your editor. No server, no deployment. Everything runs on your computer.

Total time: about 10 minutes, most of it installing the prerequisites once.

---

## 1. Install the prerequisites (once)

**The simplest way: run the installer** from the acaOS folder
(`powershell -ExecutionPolicy Bypass -File install.ps1` on Windows,
`bash install.sh` on macOS and Linux). It installs everything below, asking
before each step, and records the Python interpreter the cockpit uses in
`.acaos/python-path`. The manual steps below remain for reference.

You need three things:

1. **Python 3.9 or newer**
   - Windows / macOS: download from [python.org/downloads](https://www.python.org/downloads/). On Windows, tick **"Add python.exe to PATH"** during install.
   - Check it works: open a terminal and run `python --version` (Windows) or `python3 --version` (macOS / Linux).

2. **Claude Code**, logged into your Claude subscription
   - Install: [docs.anthropic.com/en/docs/claude-code](https://docs.anthropic.com/en/docs/claude-code)
   - Log in with your Claude account (Pro / Max / Team). There is **no API key** to paste. The AI OS uses your subscription.

3. **VS Code** (recommended): [code.visualstudio.com](https://code.visualstudio.com/)
   - Install the Claude Code extension, or just use the integrated terminal.

---

## 2. Get the project

Download or clone this folder anywhere on your machine, for example `Documents/ai-os`.

- **Download ZIP** (easiest for beginners): unzip it somewhere you can find it.
- **Or git clone** if you use git.

Then **open that folder in VS Code** (`File > Open Folder`).

---

## 2b. Install the core Python dependencies (once)

The scripts behind the skills (monitoring, healthcheck, backup...)
need three small, pinned packages. Optional skills (memory, cv-builder...)
need more, but only if you actually use them: see
`requirements-optional.txt`, never installed automatically.

From a terminal opened in the project folder:

```
python -m pip install -r requirements.txt
```

This works in a brand new terminal, with no prior setup: it does not depend on
any other Python environment already present on the machine.

---

## 3. Start Claude Code

Open the Claude Code panel in VS Code, or open a terminal **inside the project folder** and run:

```
claude
```

Claude Code loads `CLAUDE.md` automatically. You are now talking to your AI OS.

---

## 4. (Optional) Personalize it

Say, in the chat:

```
Hello baby
```

This runs the `hello-baby` onboarding. It introduces the OS, sets your
language, country and timezone, creates your life spaces (work, personal,
a shop, a career... as many as you want), runs an in-depth interview on your
needs and context, fills in `context/my-business.md` and `context/my-voice.md`
so every skill knows your business and writes in your voice, then offers to
build your knowledge wiki (Obsidian, optional). You can skip this and do it
later.

---

## 5. (Optional) Add API keys for power skills

The core works with **zero keys**. Some skills talk to outside services and need
a key. When you want one of those:

1. Copy `.env.example` to `.env` in the project root.
2. Uncomment and fill only the key you need (each key is labelled with the skill it unlocks).

For **Gmail, Google Calendar, and Google Drive**, the simplest path is the
built-in Claude connectors at [claude.ai/settings/connectors](https://claude.ai/settings/connectors).
No keys to manage: connect there, and the tools appear in your next message.

---

## Try it out

Ask for any of these in the chat:

- "Research my top 3 competitors in [industry]"
- "Write a LinkedIn post about [topic]"
- "Prep me for a meeting with [person/company]"
- "Add a task: follow up with [someone] on Friday"
- "What's on my plate this week?"
- "Do a weekly review"
- "Create a skill for [a workflow you repeat]"

---

## Windows note about hooks

The three Python safety hooks (see `.claude/settings.json`) are invoked as
`python`, which is what a standard Windows Python install (with **"Add
python.exe to PATH"** ticked) resolves to. If you notice the hooks are not
running, check that `python --version` works in a plain terminal; if it
doesn't, reinstall Python from [python.org](https://www.python.org/downloads/)
with that box checked.

The hooks are a safety net (blocking dangerous commands, keeping the daily log).
The system still works without them, but they are recommended.

---

## What's where

| Folder | What it holds |
|--------|---------------|
| `.claude/skills/` | Your skills (programs) |
| `.claude/agents/` | Subagents (workers) |
| `.claude/hooks/` | Safety hooks |
| `.claude/rules/` | System rules loaded every session |
| `config/preferences.yaml` | Language, timezone, country, model routing |
| `config/spaces.yaml` | Life spaces (name, slug, nature); read by the engine |
| `config/objectives.yaml` | Measured goals, targets and their status |
| `context/` | Your business + voice (filled by the wizard) |
| `acaBrain/` | Knowledge vault (Obsidian), if this instance uses one |
| `lib/acaos/` | Shared foundation: paths, atomic writes, data model |
| `scripts/` | Cross-cutting tools: backup, healthcheck, render_views |
| `memory/` | MEMORY.md + daily logs |
| `data/` | Operational state: pipeline, tasks, run log |
| `desktop/` | Electron shell (Omarchy desktop simulation), if this instance has one |
| `.backups/` | Verified backup archives (`scripts/backup.py`) |
| `docs/` | These guides, plus `docs/SOURCES-OF-TRUTH.md` when this instance has one |

That's it. No server to keep running, nothing to deploy. Close VS Code and your
data stays in the folder; reopen it and pick up where you left off.
