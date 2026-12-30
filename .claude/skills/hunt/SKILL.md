---
name: hunt
description: "Run the HUNT loop: any search goal that has no dedicated pack. Find a flat or a house, a car, clients or prospects, gigs, a buyer, a partner, a supplier. Prepares the next leads with their contact and message, records what was sent and what came back, adapts the search. Use when the user says \"find me leads\", \"prepare my prospects\", \"I sent it\", \"they answered\", or gives feedback on a lead."
---

# hunt: find one among many

HUNT is one of the four verbs of the OS (hunt, train, build, grow), and the
most universal one. A hunt goal is won by finding the right one among many outside candidates:
the loop sources and qualifies leads, prepares the approach, the user acts,
the answers teach which leads and which messages work. Seed deliverable: a
lead. Seed cadence: every 3 days.

## What a good case is

One lead, qualified against what the user said they want, with why it fits,
the contact to reach (never invented: a public source, or a placeholder), and
the message ready to send in the user's voice (`context/my-voice.md`). The
OS never sends: the user does.

Sources: WebSearch, and the leads the user pastes. Many sites forbid
automated reading: when one cannot be read, say so rather than guessing.

## The loop (the same for every goal)

The routine `python scripts/routines_claude.py run loops` (every night at
02:00, a Claude session only when a loop is due) follows
`config/prompts/loop-batch.md`. In a chat session, do the same by hand:

```bash
python scripts/loops.py list                      # every loop, due or not
python scripts/loops.py spec <objective>          # what it prepares and asks
python scripts/loops.py pending <objective>       # feedback to learn from
python scripts/loops.py new <objective> --title "..." --body-file case.md \
    --kind lead --data-file lead.json   # {"name", "contact", "message", "scores"}
python scripts/loops.py update <case> --data-file stage.json   # {"stage": "contacted"}
python scripts/loops.py stats <objective>         # the trend, tied to the goal
```

**The user gives feedback in chat** ("I sent it but changed the intro"): find the case
(`loops.py list`, then its `cases/` folder), and record the answers:

```bash
python scripts/loops.py feedback <case> --set done=yes --set answer=none --set remarks="never open with the price"
```

They can also fill `feedback.md` in the case folder directly. Then run the
learning pass as the routine does (observe, promote when ripe, processed).

**The loop adapts, the family does not decide for it**
(`.claude/rules/goal-loop.md`). When the user asks for something else, or
the feedback shows a deliverable is useless, rewrite the loop's
specification with `python scripts/loops.py write-spec <objective> --file
spec.yaml --reason "..."`.
