# acaOS, Local Edition

> Turns Claude Code in VS Code into your AI operating system for your business. 100% local. No server, no website to host, no deployment.

The acaOS is a folder you open in VS Code. Once it is open, you talk with your AI
assistant directly in the chat, and it knows your business, writes with your
voice, does your research, manages your tasks and learns over time. You install
it once, and you use it like a normal conversation.

No technical skill required. If you can install software and copy-paste, you can install it.

> [!NOTE]
> acaOS ships **blank**: no identity, no goal, no data. Everything you see is
> written on your machine during [your first use](#your-first-use).
>
> acaOS was designed by **acaFly**. The very first foundation
> was the open source project **[AI OS (Local Edition)](https://thomas-berton.com)**
> by Thomas Berton; many thanks to him.

---

## Table of contents

- [What you need](#what-you-need)
- [Step-by-step installation](#step-by-step-installation)
- [Your first use](#your-first-use)
- [What's inside](#whats-inside)
- [Connect Gmail, Calendar, etc. (optional)](#connect-gmail-calendar-etc-optional)
- [Memory](#memory)
- [Troubleshooting](#troubleshooting)
- [Going further](#going-further)
- [Project origin](#project-origin)

---

## What you need

**A coding agent**, on your own subscription: Claude Code, Codex, Cursor,
Zcode or any agent that works on a folder ([which agents, what each can do](docs/COMPATIBILITY.md)).
Everything else, the installer sets up for you, asking before each step:

| Installed for you | What it is for |
|---|---|
| **Python 3.9+** and its packages | Runs the internal scripts |
| **Node 22+** and the cockpit's packages | The cockpit, your daily interface, and its chat with your agent |
| **Playwright's Chromium** | Scripts that read the web when there is no API |
| **VS Code, Obsidian** (optional) | An editor to open the folder, a reader for your knowledge vault |

> [!WARNING]
> **Safety depends on your agent.** With Claude Code, hooks and permission
> rules block destructive commands and the agent's direct reads of your
> secrets (`.env`); a script can still read them. With Codex, Cursor and the others, these guardrails are only
> written instructions the agent is asked to follow: nothing enforces them
> ([docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)). The undo covers the
> acaOS folder only: an email sent or an API call cannot be undone.

> [!NOTE]
> **How much does it cost?** Nothing beyond your agent's subscription: no API
> key for the agent. Some agents have free tiers; Claude Code needs Claude Pro
> or above. Details: [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

---

## Step-by-step installation

### Step 1: Get the folder

Two options; pick the simplest for you:

- **Easiest:** on the project's GitHub page, click the green **`Code`** button, then **`Download ZIP`**. Unzip the file somewhere easy to find (for example in `Documents`).
- **If you use git:** clone the repository.

```bash
git clone https://github.com/Fsellam1312/acaOS-public.git acaOS
```

### Step 2: Run the installer

Open a terminal **inside the folder**, then:

| Your computer | Type |
|---|---|
| **Windows** | `powershell -ExecutionPolicy Bypass -File install.ps1` |
| **macOS, Linux** | `bash install.sh` |

Each step says what it will do and waits for your yes. Nothing is scheduled
and nothing is sent. At the end it checks the whole OS and tells you which
coding agents it found. Run it again any time: what is already there is kept.

### Step 3: Open the folder in your agent, and say hello

Open the acaOS folder in your coding agent (File > Open Folder, or start its
command line inside the folder), then say:

```
hello baby
```

The OS introduces itself and sets itself up around your goals. Claude Code
reads `CLAUDE.md` by itself; most other agents read `AGENTS.md` by themselves.
If yours does not, tell it once: "read AGENTS.md and follow it".

### Step 4: Open the interface (Electron)

On Windows, double-click `desktop/acaOS.cmd`. On any system:

```bash
cd desktop
npm install   # the first time only
npm start
```

---

## Your first use

To get started, simply tell it, in the chat:

```
Hello baby
```

The OS introduces itself, sets your language, your country and your timezone,
then has you create your **life spaces**: a work space, a personal space, or
something else (a shop, a blog, a corporate career... you are the one naming
them, as many as you want). It then runs an in-depth interview to detail your
needs and your context, writes your context files for you, checks that it
sounds like you, and finally offers to build your knowledge wiki (Obsidian,
optional). At any time you can also fill `context/` by hand.

Otherwise, dive straight in. A few examples to type:

- `Research my top 3 competitors in [your industry]`
- `Write a LinkedIn post about [your topic]`
- `Prep me for my meeting with [person or company]`
- `Add a task: follow up with the client on Friday`
- `What's on my plate this week?`
- `Do my weekly review`
- `Create a skill for [a task you repeat often]`

> [!TIP]
> Talk to it normally, in your own language. No special commands needed. If you don't know what to do, ask it: *"What can you do?"*

---

## What's inside

### Skills (your programs)

**Core skills (no key, work right away):**

| Skill | What it does |
|-------|--------------|
| `research` | In-depth research on any topic (web search) |
| `weekly-review` | Structured weekly review and plan for the next week |
| `task-manager` | Task and project management (local database) |
| `skill-creator` | Creates your own tailored skills |

> [!NOTE]
> When a request deserves a skill that is absent, the OS first offers to find one (the `artiste-voleur` skill). To create your own: `skill-creator`.

<details>
<summary><strong>Advanced skills (require an API key, optional)</strong></summary>

| Skill | What it does | Required keys |
|-------|--------------|---------------|
| `memory` | Semantic memory, auto-capture, deduplication | OpenAI, Pinecone |
| `scheduler` | Reminders and recurring tasks | variable |

The keys go into a `.env` file (see [Connecting services](#connect-gmail-calendar-etc-optional)).

</details>

> [!NOTE]
> This edition also carries business skills (`monitoring`, `grill-me`...), which do not appear in this generic table to avoid maintaining a second list. The real, up-to-date list is always `.claude/skills/` itself, or `docs/SKILLS-GUIDE.md`.

### Agents (your specialized assistants)

| Agent | Model | Role |
|-------|-------|------|
| `researcher` | Sonnet | Research (read-only) |
| `content-writer` | Sonnet | Writing with your voice |
| `code-reviewer` | Opus | Code quality analysis |

### Hooks (your safety net)

Three small automatic guards the AI cannot bypass:

- **Before an action**: blocks dangerous commands (`rm -rf`, etc.)
- **End of response**: keeps your daily journal up to date
- **After a script**: checks that the output is correct

---

## Connect Gmail, Calendar, etc. (optional)

The core works without any key. When you want to plug in an external service:

**For Gmail, Google Calendar and Google Drive**, the simplest way is to use the **Claude connectors**:

1. Go to [claude.ai/settings/connectors](https://claude.ai/settings/connectors)
2. Connect the service you want and grant access
3. Come back to Claude Code: the tools are available from your next message

No keys to manage.

**For the other services** (Perplexity, Slack, Gamma, etc.):

1. Copy the `.env.example` file and rename the copy to `.env`
2. Uncomment (remove the `#`) and fill in only the key you need (each key states the skill it unlocks)

> [!WARNING]
> Never put a password in these files, only API keys. And never share your `.env` file (it is already ignored by git).

---

## Memory

The AI OS remembers things from one session to the next, all of it local, with no cloud:

1. **Native memory**: Claude Code's project memory, loaded automatically at every session.
2. **Daily journals**: `memory/logs/` and the `memory/MEMORY.md` index (the important facts, always in front of the AI).
3. **Vector memory** (optional, for advanced users): semantic search via the `memory` skill. Disabled by default.

---

## Troubleshooting

<details>
<summary><strong>The hooks do not trigger</strong></summary>

The hooks are invoked with `python` (already the case in `.claude/settings.json`, on every platform). Two known failure modes:

- **Windows**: if `python` opens the Microsoft Store or is not found, reinstall Python from [python.org](https://www.python.org/downloads/) ticking **"Add python.exe to PATH"**, then restart VS Code.
- **macOS / Linux**: some systems only ship `python3`. If the hooks stay silent, open `.claude/settings.json` and replace the three `python` with `python3`.

Good to know: even if the hooks do not run, the rest of the system works. The hooks are only a safety net.

</details>

<details>
<summary><strong>"claude: command not found"</strong></summary>

Claude Code is not installed or not in the PATH. Go back to the installation step for [Claude Code](https://docs.anthropic.com/en/docs/claude-code) and restart VS Code after installing.

</details>

<details>
<summary><strong>"python: command not found"</strong></summary>

Python is not installed or not in the PATH. Reinstall it from [python.org](https://www.python.org/downloads/) ticking **"Add python.exe to PATH"** (Windows), then restart VS Code.

</details>

<details>
<summary><strong>An advanced skill returns a missing-key error</strong></summary>

That is expected: this skill needs an API key. Either add it to `.env` (see the connection section), or use a core skill that requires no key.

</details>

---

## Going further

- **Create a tailored skill**: say *"Create a skill for [your workflow]"*. See [docs/SKILLS-GUIDE.md](docs/SKILLS-GUIDE.md).
- **Add MCP servers** (Notion, Perplexity, Slack...): see [docs/MCP-SERVERS.md](docs/MCP-SERVERS.md).
- **Enable vector memory**: see [docs/MEMORY-UPGRADE.md](docs/MEMORY-UPGRADE.md).
- **Understand the architecture**: see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- **Detailed setup guide**: see [docs/SETUP.md](docs/SETUP.md).

---

## Project origin

**acaOS** is designed and maintained by **acaFly**. The very first foundation (the core skills, the agents, the hooks, the file-based memory) was the open source project **[AI OS (Local Edition)](https://thomas-berton.com)** by **Thomas Berton**, founder of the Azuro AI agency. acaOS started from it, made it its own and extended it in depth: Python foundation (`lib/acaos/`), steering by measured goals, the `acaBrain/` vault, a desktop interface and a multi-identity system.

To explore the original project:

- **Thomas Berton's YouTube channel** (Claude Code + AIOS tutorials): [youtube.com/@thomasbssh](https://youtube.com/@thomasbssh)
- **His agency, Azuro AI**: [azuro-ai.com](https://azuro-ai.com)

---

## Project structure

```
acaos/
├── CLAUDE.md              # The kernel: the system instructions
├── .claude/
│   ├── skills/            # The skills (your programs)
│   ├── agents/            # The 3 agents (your assistants)
│   ├── hooks/             # The 3 hooks (safety)
│   └── rules/             # The rules loaded at every session
├── config/                # Preferences, measured goals, automations
├── context/               # Your business + your voice (filled by the assistant)
├── acaBrain/              # Obsidian knowledge vault (if enabled for this business)
├── lib/acaos/             # Shared foundation: paths, atomic writes, data model
├── scripts/               # Backup, health checks, regenerated views
├── memory/                # MEMORY.md + daily journals
├── data/                  # Local databases (tasks, pipeline, etc.)
├── desktop/               # Electron cockpit: the desktop interface
├── .backups/              # Verified backup archives (`scripts/backup.py`)
└── docs/                  # The guides. `docs/SOURCES-OF-TRUTH.md` says which
                           # file is authoritative for what.
```

> `config/`, `context/`, `data/`, `memory/` and `acaBrain/` ship empty and
> fill up as you use the OS.

---

## License

MIT license: free to use, modify and distribute. See [LICENSE](LICENSE).
