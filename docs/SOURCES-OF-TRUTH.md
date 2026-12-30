# acaOS Sources of Truth

This document answers a single question: **when two files contradict each
other, which one wins?**

Written on 2026-09-11, after an audit found five active contradictions.
They all had the same cause: one business rule copied into `context/`, into
`memory/`, into a skill, into a skill reference and into an acaBrain index.
Five copies, five update rhythms, three copies gone wrong without anyone
noticing.

The structural rule that replaces this:

> **A piece of information has a single owner file. Everywhere else, it is
> referenced; it is not copied. When a copy is necessary for a tool, it is
> generated from the source and carries its origin banner.**

---

## 1. The authoritative files

| Domain | Owner file | What it decides |
|---|---|---|
| **Identities** | `context/my-business.md` | The two identities, the clients, the proof, the public positioning |
| **Career history** | `acaBrain/<space>/profil/cv-master.yaml` | Every experience: title, organization, dates, **contract type**. Render source of every CV |
| **Long-form narrative** | `acaBrain/<space>/profil/professional-experiences.md` | The detail of the missions, the tracked numbers. Does not set the type of a contract: `cv-master.yaml` does |
| **Voice** | `context/my-voice.md` | Tone, A/B/C/D registers, **signature**, writing bans |
| **Goals** (measured or manual) and **the goal tree** (sub-goals, the verb of each leaf: hunt, train, build, grow) | `config/objectives.yaml` | Period (global, or specific to one goal via `measure.deadline`), KPIs, end goals, targets and **the status of each target**. Written by `hello_baby.py` at onboarding; `context/my-business.md` only points here |
| **Runtime preferences** | `config/preferences.yaml` | Language, timezone, difficulty, the default autonomy of a new goal, the agent the user works with (the night routines run through Claude Code only for now), model routing |
| **How far each goal's routine goes on its own** (autonomy 1 prepare to 4 act, its target, the actions level 4 may do alone) and **which goals are sensitive** | `config/objectives.yaml`, keys `autonomy` and `sensitive` on the goal (its sub-goals follow) | The ladder, the step-by-step rule and the guard of sensitive goals (autonomy 1, difficulty at most 2, no skipping): `lib/acaos/autonomy.py`. Changed with `scripts/autonomy.py set`, never by the routine itself |
| **The chat's status lines** (what the cockpit shows while the agent works, in the user's language and slang) | `context/status-lines.yaml` (user layer; absent means neutral lines) | One list per state (thinking, reading, searching, editing, running, fetching, waiting), written by `hello-baby` and rewritten when a line does not sound like the user; read by `desktop/main.js` |
| **How the user likes to be treated** (pace, humor, how often to be asked, gentle topics, learned signals) | `context/comfort.yaml` (user layer; absent means the defaults) | Learned by the OS and corrected by the user (`scripts/comfort.py`, format in `lib/acaos/comfort.py`). Pacing, never a diagnosis |
| **Automations** | `config/automations.yaml` | What exists, what is scheduled, what is not |
| **Vault organization** | `acaBrain/00-DOCTRINE.md` | Taxonomy, import rules, deduplication, MOC coverage |
| **Installed goal packs** | where the folder is: `.claude/skills/` (installed) or `.claude/skills-catalog/` (parked) | Which packs Claude loads. A pack declares itself in its `pack.yaml` (kind, loop family, goals served, requirements; `lib/acaos/packs.py`); no list elsewhere repeats which are installed. Moved by `scripts/skills.py` and by the `hello-baby` welcome |
| **Goal loops** (what each loop prepares, how often, what it asks back) | `data/<identity>/<objective>/loop.yaml` (a sub-goal: `data/<identity>/<objective>/<sub-goal>/loop.yaml`) | Written for the user at onboarding and rewritten by the routine as the feedback teaches (`scripts/loops.py write-spec`, reasons logged in the loop's `learning.json`). Without it, the family seed of `lib/acaos/loops.py` applies. The rule: `.claude/rules/goal-loop.md` |
| **The screen of a space** (what its Overview shows first, what it hides) and **its widgets** | `data/<space>/screen.yaml`, `data/<space>/widgets/<name>/` | Data, never app code: the cockpit stays one generic shell (`desktop/`). Written by the `hello-baby` welcome and rewritten by the loops routine (`scripts/screen.py write`, reasons in `screen-log.json`); a widget is written in session with the user. Format and widget contract: `lib/acaos/screen.py` |
| **Data model** | `lib/acaos/model.py` | Identities, statuses, events, issues, transitions |
| **The instructions every agent reads** | `AGENTS.md` | The single source. `CLAUDE.md` only imports it (`@AGENTS.md`) and adds what is specific to Claude Code; the health check fails if the import goes missing |
| **The coding agents and what each can do** (what it reads, how it runs unattended, hooks, chat in the cockpit, free tier, sources) | `lib/acaos/agents.py` | Renders `docs/COMPATIBILITY.md` and `data/generated/SKILLS-INDEX.md` (`scripts/agents.py render`); a fact carries its source and date, what nobody checked says so |
| **The Python acaOS runs on** | `.acaos/python-path` (written by the installer), `lib/acaos/interpreter.py` | acaOS's own `.venv`, one path in one file. Every script switches to it by itself, the cockpit and the scheduled tasks use it; the health check section `environment` verifies it, that every import is declared in `requirements.txt` or `requirements-optional.txt`, and that every `acaOS*` scheduled task points at it |
| **Undo points** (a snapshot before each session and routine, and the undo) | `lib/acaos/snapshots.py` | Pure Python, contents stored once in `.acaos/snapshots/` (outside both layers). Taken by the SessionStart hook (Claude Code), the routines, and by any other agent per `AGENTS.md`; undone with `scripts/snapshots.py undo --last` or the cockpit's Undo button. A routine that cannot take its snapshot does not start |
| **Who owns each file: the core or the user layer** | `lib/acaos/layers.py` | The core is replaced by a new version (`scripts/layers.py apply --from <release>`); the user layer (config, context, data, vault, memory, the user's own skills) is never written by an update, and retired examples never come back. Core skills are listed in `CORE_SKILLS`: any other skill folder is the user's. A personal addition to the instructions goes in `CLAUDE.local.md`, never in `CLAUDE.md` |
| **Life spaces** (names, slugs, natures, and which space carries the applications tracking) | `config/spaces.yaml` | Read by the engine and the cockpit, with fallback to the two example spaces; written by the `hello-baby` welcome |
| **Consistency of public materials** | `config/coherence-supports.yaml` | No values: where to read the authoritative value and where to compare it (Malt, LinkedIn, CV, proof, letters). Checked by `healthcheck.py --section coherence`. The shipped example is retired at onboarding and replaced by an empty file |

## 2. Operational data

A state never lives in a narrative document. It lives in a piece of data.

| Data | File | Written by | Read by |
|---|---|---|---|
| Free-form tasks | `data/tasks.db` | `task-manager/scripts/task_db.py` | dashboard, `monitoring` |
| Automation runs | `data/runs.json` | all scripts, via `lib/acaos/runs.py` | `scripts/automations.py`, health check |
| What the OS asked the user and when (the routine offer, the feedback moments) and the answers | `data/asks.json` | `lib/acaos/asks.py` through `scripts/asks.py` | the session start, `hello-baby`; kept out of the undo points |
| The welcome so far: answers given, step reached (a welcome cut short resumes from it) | `data/onboarding.json` | `hello-baby/scripts/hello_baby.py --save` | `hello-baby --resume` |
| Notifications: what happened on the OS while the user was away | `data/notifications.jsonl` | `lib/acaos/notifications.py`, called by `runs.record` | the shell (read-only); what is read is kept in the shell's state, not in `data/` |

## 3. Generated files

They carry a `<!-- GENERATED AUTOMATICALLY, DO NOT EDIT BY HAND` banner.
Editing them by hand is pointless: the next generation overwrites.
`scripts/healthcheck.py` reports any gap between the source and the generated
file.

| Generated file | Source | Generator |
|---|---|---|

## 4. The journals

`memory/logs/YYYY-MM-DD.md` tells what happened on a given day. **A journal
is never a rule.** A decision read in a journal has no effect unless it was
written into the owner file of its domain. That is what the consolidation
protocol in `.claude/rules/memory-protocol.md` says.

`memory/MEMORY.md` is an index of pointers, not a store of rules.

`memory/notes.md` keeps what the user wants at hand: reminders, postponed
work, things to settle. **A note is authoritative for nothing.** When it
becomes a decision, it moves into the owner file of its domain and a line
records it in `memory/decisions.md`. The cockpit displays it read-only; it is
written by hand.

## 5. Entry points

```bash
# What there is to do, per identity
python .claude/skills/monitoring/scripts/monitoring.py actions --identity <slug>

# The metrics, computed once for all interfaces
python .claude/skills/monitoring/scripts/monitoring.py metrics

# The week's summary (sends, interviews, contacts...), same computation everywhere
python .claude/skills/monitoring/scripts/monitoring.py weekly-review


# The network and the bookings
python .claude/skills/monitoring/scripts/tracking.py due

# What really runs, and what does not
python scripts/automations.py --format table

# The consistency check
python scripts/healthcheck.py --format text

# Regenerate the views
python scripts/render_views.py
```

## 7. How to add a rule

1. Find the owner file of the domain in table 1.
2. **Edit the existing rule there**, rather than stacking an instruction on
   top. An instruction stacked on a contradicted rule fixes nothing: it
   creates a sixth copy.
3. If the rule was copied elsewhere, replace the copy with a reference.
4. If a tool needs a copy, generate it and give it its banner.
5. Run `python scripts/healthcheck.py`. The `rules` section detects the return
   of removed rules; add a pattern to `RETIRED_RULES` when a new rule
   replaces an old one.
