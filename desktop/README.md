# acaOS Desktop

Local cockpit over the AI OS. It opens on a **chat with your own coding
agent**, dressed like the Claude app (shadow tones and aubergine); the
top-left button opens the menu: the sections (objectives,
tasks, vault, journal...), your spaces and their goal loops, and the
sessions of the selected agent in this folder.

## The chat

The chat reaches the agent over ACP, the Agent Client Protocol
(`lib/acp.js`: JSON-RPC, one message per line on the agent's stdio). Which
command starts which agent is read from `lib/acaos/agents.py` (`python
scripts/agents.py chat`), never written in the cockpit; Claude Code goes
through the official `@agentclientprotocol/claude-agent-acp` adapter,
started with `npx` (Node 22 or newer). The renderer only sends an agent name,
a session id, a text or a permission choice; every agent text is escaped.

- A new chat takes a snapshot before its first message (nothing is
  irreversible); no snapshot, nothing is sent.
- A tool call shows as one status line in the user's own words
  (`context/status-lines.yaml`, written by `hello-baby`), its raw detail
  behind a click. Permissions become a card; nothing is allowed automatically.
- The sessions listed are the agent's own, filtered on this folder.
- The tour runs on first launch (replayable from the menu); its feedback
  question goes through `scripts/asks.py`.

## Run

Double-click `acaOS.cmd` (it runs `npm install` itself on first launch), or from a terminal:

```
npm install    # the first time only (downloads Electron)
npm start
```

The launcher prefers the packaged executable when it has been built
(`out\acaOS-win32-x64\acaOS.exe`, see Packaging below) and falls back to the
sources through Electron otherwise. Either way it points the cockpit at the
project with `ACAOS_ROOT` — the same variable the Python foundation reads
(`lib/acaos/paths.py`).

If the window does not open and the process returns immediately,
`ELECTRON_RUN_AS_NODE=1` is present in the environment (VS Code sets it in its
integrated terminals). `acaOS.cmd` clears that variable; that is the whole
point of the script.

## Packaging

```
npm run make      # app folder + Squirrel installer + portable zip, under out/
npm run package   # the application folder only
```

The packaged binary reads no embedded copy of the project: it serves the
acaOS folder it is pointed at (`ACAOS_ROOT`, set by `acaOS.cmd`). Copy the
zip anywhere, launch `acaOS.exe` with `ACAOS_ROOT` set to the project, or
install the Squirrel setup and use the `acaOS.cmd` launcher next to it.

## What the app reads and writes

The skills remain the only writers (the chat's agent writes like it would
in its own window, after its permission cards), with one exception,
feedback that a learning pass reads:

- the **goal loop answers**: in Objectives, every objective with a family
  shows its loop (what its `loop.yaml` says it prepares, what it learned) and
  its latest cases, each with the form it was prepared with. Saving runs
  `scripts/loops.py feedback`, the same command as in chat, and the next
  `routines_claude.py run loops` learns from the answers. The view knows no
  family and no deliverable: a train loop for weight loss shows its workouts
  and menus, a grow loop its news watch and agenda, from the loop's own files.

The app is the same generic shell for every user. What each space's Overview
shows first (loops, a pinned line, the user's own widgets) and which standard
blocks it hides is data too (`data/<space>/screen.yaml`, `lib/acaos/screen.py`).
A widget is a self-contained page run in a sandboxed frame: it gets its
`data.json` by message and reaches neither the bridge, the disk nor the page.
Nothing per user is ever written into `desktop/`, so a `git pull` stays safe.

| View | Source |
|---|---|
| Objectives and indicators | `monitoring.py snapshot`, which reads `config/objectives.yaml` |
| Goal loops and their cases | `scripts/loops.py cockpit`, which reads `data/<space>/<objective>/` |
| The space's screen and widgets (Overview) | `scripts/screen.py cockpit`, which reads `data/<space>/screen.yaml` and `data/<space>/widgets/` |
| Next actions | `monitoring.py snapshot`, derived from the registries |
| Continuous improvement | `data/audits/*.json`, written by `scripts/routines_claude.py run audit` |
| Free tasks | `data/tasks.db` via `task-manager/scripts/task_db.py` |
| Automations | `scripts/automations.py` |
| Vault | `acaBrain/` |
| Journal | `memory/logs/` |
| Notes | `memory/notes.md`, read-only: the cockpit never writes it |
| Tools | frontmatter of the `.claude/skills/*/SKILL.md` |

**The application computes no figure itself.** It asks for the same computation
as the command line and the tests, from
`.claude/skills/monitoring/scripts/monitoring.py`. Two interfaces counting on
each side end up displaying two different figures for the same thing; it
happened, hence this rule.

Two families of counters, never mixed: the **stocks** say where the cases stand
today (counted on statuses), the **cumulatives** say what happened (counted on
dated events). A step reached therefore stays counted after the case
closes.

## Conventions

- A task belongs to an identity through its `tags` field (the slug of
  a space). A task without a tag shows up in every space.
- A KPI whose `source` points to `pipeline.json` computes itself by counting
  the statuses listed in its rules. The others wait for an entry.
- A `target: 0` means "a stock that must drain", not a goal to reach.

## Structure

```
desktop/
├── main.js        # main process: disk reads, IPC, window
├── preload.js     # contextIsolation bridge
├── acaOS.cmd      # Windows launcher (packaged exe when built, else sources)
├── scripts/       # make.cjs: packaging (app folder, installer, zip)
└── src/           # index.html, styles, then four renderer layers loaded in
                   # order: helpers.js, i18n.js, views.js, renderer.js
```
