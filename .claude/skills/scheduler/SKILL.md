---
name: scheduler
description: Set reminders and recurring tasks locally. Use when the user says "remind me", "schedule", "set a reminder", "run this every day/week", or wants something to happen later. On the Local Edition there is no server; recurring work runs through the machine's scheduler (Task Scheduler on Windows, launchd on macOS, cron on Linux, through lib/acaos/scheduler.py, scripts/daily_routine.py and scripts/routines_claude.py), and plain reminders through the task-manager skill.
---

# Skill: Scheduler (Local Edition)

## To read before acting

`config/automations.yaml` (what is declared) and `python scripts/automations.py --format table` (what really runs).

> Reminders and recurring actions on your own machine. No server, no cron daemon, no Telegram.

The original AI OS scheduled work with server-side cron and delivered reminders over Telegram. The Local Edition has neither. Instead, use the tools that run on the user's own machine.

## How to schedule things locally

### 1. Recurring work that must run without a session -> the machine's scheduler
What actually runs on this machine is registered in `config/automations.yaml` and triggered by the machine's scheduler:

- `scripts/daily_routine.py`: the daily routine (deterministic scripts).
- `scripts/routines_claude.py`: `claude -p` sessions (the OS audit and the goal loops). Subcommands: `install`, `status`, `uninstall`.

To add or change a recurring job, extend one of these scripts and declare it in `config/automations.yaml` (see the header of that file). Check the real state with `python scripts/automations.py --format table`. Never announce a schedule that is not in that table.

### 2. Ad hoc Claude actions during a session -> `/schedule` and `/loop`
Claude Code can also run a prompt on an interval (`/loop`) or a routine on a cron schedule (`/schedule`), but only while Claude Code is available. Use them for one-off or short-lived needs, not for anything that must survive a closed session. Confirm the exact time, timezone (`config/preferences.yaml`), and what should happen.

### 3. Plain reminders and due dates -> task-manager
For "remind me to do X on Friday", the simplest durable option is a task with a due date in the `task-manager` skill. It persists in SQLite and shows up when the user asks "what's on my plate".

```bash
python .claude/skills/task-manager/scripts/task_db.py add --title "Follow up with Acme" --due 2026-06-06 --identity freelance
```

`--identity` is required (`freelance`, `music`, or `common`); ask if it is not obvious from context.

## Choosing between them

| User intent | Use |
|-------------|-----|
| "Run something every morning, even with no session open" | the machine's scheduler (`config/automations.yaml`) |
| "Check the deploy every 5 minutes" | `/loop` |
| "Remind me to call the bank Friday" | `task-manager` task with a due date |
| "One-off: ping me at 3pm today" | `/schedule` one-time run, or a dated task |

## Notes
- There is no `remind.sh` / `trigger_claude.sh` in the Local Edition. Those were server-cron + Telegram scripts and have been removed.
- `/schedule` and `/loop` run only while Claude Code is available. The machine's scheduler runs when the computer is on. Neither is a 24/7 server.
