---
name: train
description: "Run the TRAIN loop: any goal made of repeated sessions that move a measure. Learn to code, a language or an instrument, get fit, lose weight, prepare an exam, drop a bad habit (doomscrolling, procrastination). Prepares the next sessions (workouts, menus, study blocks, exercises), records how they went, adapts the next ones. Use when the user says \"prepare my week\", \"my session was too hard\", \"the menu\", \"how is my training going\", or gives feedback on a session."
---

# train: sessions that move a measure

TRAIN is one of the four verbs of the OS (hunt, train, build, grow). A train
goal advances through repeated sessions: the loop plans them, the
user does them and says how it went, the next ones adapt (lighter, harder,
different). Seed deliverable: a session. Seed cadence: weekly, sessions per
week from the difficulty in `config/preferences.yaml`.

## What a good case is

Ready to use without thinking: a workout with its exercises, sets, loads and
rest; a menu with its dishes, quantities and shopping list; a study or
practice block with its exercises and its goal of the day; for a habit to
drop, the day's plan with its trigger, its replacement and its check-in. Tailored to what the user said
about their level, their time, their equipment, their tastes.

Health: general and prudent training and nutrition only. No diagnosis, no
treatment, no prescription; anything medical goes to a professional.

## The loop (the same for every goal)

The routine `python scripts/routines_claude.py run loops` (every night at
02:00, a Claude session only when a loop is due) follows
`config/prompts/loop-batch.md`. In a chat session, do the same by hand:

```bash
python scripts/loops.py list                      # every loop, due or not
python scripts/loops.py spec <objective>          # what it prepares and asks
python scripts/loops.py pending <objective>       # feedback to learn from
python scripts/loops.py new <objective> --title "..." --body-file case.md \
    --kind session --data-file session.json   # {"items": [...]}, or --kind menu
python scripts/loops.py stats <objective>         # the trend, tied to the goal
```

**The user gives feedback in chat** ("my session was too hard"): find the case
(`loops.py list`, then its `cases/` folder), and record the answers:

```bash
python scripts/loops.py feedback <case> --set done=yes --set adjust=-1 --set mood=3 --set measure="82.4 kg"
```

They can also fill `feedback.md` in the case folder directly. Then run the
learning pass as the routine does (observe, promote when ripe, processed).

**The loop adapts, the family does not decide for it**
(`.claude/rules/goal-loop.md`). When the user asks for something else, or
the feedback shows a deliverable is useless, rewrite the loop's
specification with `python scripts/loops.py write-spec <objective> --file
spec.yaml --reason "..."`.
