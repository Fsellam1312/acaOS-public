---
name: build
description: "Run the BUILD loop: create something from zero, the goal ends once it exists. Open a shop, found a company, launch a YouTube or TikTok channel, an AI project, build a house, start an investment project, a second career or a career change, write a book, organize an event. Plans the next milestones with their dependencies (kanban, agenda), tracks what was done and what blocked, adapts the plan. Use when the user says \"what's next on the project\", \"plan the project\", \"I'm blocked on\", or gives feedback on a milestone."
---

# build: steps until the thing exists

BUILD is one of the four verbs of the OS (hunt, train, build, grow). Once the
thing exists, keeping it alive and growing it is GROW. A build goal ends when the thing exists: the loop keeps the plan (milestones,
dependencies, the next action), the user moves it forward, the loop learns
how long things really take and what keeps blocking. Seed deliverable: a
milestone. Seed cadence: weekly.

## What a good case is

A milestone small enough to finish in the cadence, with its concrete next
actions, what it depends on and what depends on it. When the goal calls for
it, the loop grows its own deliverables: a kanban agenda, a daily news watch
tailored to the project, a decision memo. Write them into the loop's
specification rather than squeezing them into a milestone.

## The loop (the same for every goal)

The routine `python scripts/routines_claude.py run loops` (every night at
02:00, a Claude session only when a loop is due) follows
`config/prompts/loop-batch.md`. In a chat session, do the same by hand:

```bash
python scripts/loops.py list                      # every loop, due or not
python scripts/loops.py spec <objective>          # what it prepares and asks
python scripts/loops.py pending <objective>       # feedback to learn from
python scripts/loops.py new <objective> --title "..." --body-file case.md \
    --kind milestone --data-file step.json   # {"status", "depends_on", "due"}
python scripts/loops.py update <case> --data-file done.json   # {"status": "done"}
python scripts/loops.py stats <objective>         # the trend, tied to the goal
```

**The user gives feedback in chat** ("the supplier step took twice as long"): find the case
(`loops.py list`, then its `cases/` folder), and record the answers:

```bash
python scripts/loops.py feedback <case> --set done=partial --set time="2 days instead of 1" --set blocker="waiting for the quote"
```

They can also fill `feedback.md` in the case folder directly. Then run the
learning pass as the routine does (observe, promote when ripe, processed).

**The loop adapts, the family does not decide for it**
(`.claude/rules/goal-loop.md`). When the user asks for something else, or
the feedback shows a deliverable is useless, rewrite the loop's
specification with `python scripts/loops.py write-spec <objective> --file
spec.yaml --reason "..."`.
