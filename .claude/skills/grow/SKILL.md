---
name: grow
description: "Run the GROW loop: keep what already exists alive and make it grow. A business, an audience, client relations, and their upkeep on time (invoices, bills, recurring admin, a newsletter). Prepares what is due before it is due and the next growth actions, tracks the indicator, adapts. Use when the user says \"what's due\", \"prepare the invoices\", \"grow my business\", \"my audience is stuck\", \"it was late\", or gives feedback on a recurring task."
---

# grow: keep it alive, make it grow

GROW is one of the four verbs of the OS (hunt, train, build, grow). A grow
goal is about something that already exists. Its first floor is upkeep:
recurring obligations met on time, toward counterparts the user already
knows. Above it, growth: the indicator that matters (sales, followers,
revenue, retention) moved by small, measured actions. Seed deliverable: an
action. Seed cadence: weekly.

## What a good case is

Upkeep: the occurrence ready to complete (the invoice filled, the message to
the venue drafted, the form pre-filled), its due date on top. When a pack
knows the trade, use it.

Growth: one experiment with its idea, what to do this week, and how its
effect on the indicator will be read. The feedback asks the indicator's value,
so the loop sees what worked.

## The loop (the same for every goal)

The routine `python scripts/routines_claude.py run loops` (every night at
02:00, a Claude session only when a loop is due) follows
`config/prompts/loop-batch.md`. In a chat session, do the same by hand:

```bash
python scripts/loops.py list                      # every loop, due or not
python scripts/loops.py spec <objective>          # what it prepares and asks
python scripts/loops.py pending <objective>       # feedback to learn from
python scripts/loops.py new <objective> --title "..." --body-file case.md \
    --kind action --data-file action.json   # {"idea", "test", "due"}
python scripts/loops.py stats <objective>         # the trend, tied to the goal
```

**The user gives feedback in chat** ("the invoice had the wrong address"): find the case
(`loops.py list`, then its `cases/` folder), and record the answers:

```bash
python scripts/loops.py feedback <case> --set done=late --set fix="billing address changed"
```

They can also fill `feedback.md` in the case folder directly. Then run the
learning pass as the routine does (observe, promote when ripe, processed).

**The loop adapts, the family does not decide for it**
(`.claude/rules/goal-loop.md`). When the user asks for something else, or
the feedback shows a deliverable is useless, rewrite the loop's
specification with `python scripts/loops.py write-spec <objective> --file
spec.yaml --reason "..."`.
