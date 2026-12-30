---
name: monitoring
description: Answer "what should I be doing now", "where do I stand", "what follow-ups are due". Derives the next actions from the tracking registry and the task database, computes the objective indicators, and maintains the generic relational tracking registry. Use when the user asks for their status, their priorities of the day, or wants to record a contact or an opportunity.
model: sonnet
user-invocable: true
---

# Monitoring

The junction between the objectives and what there is to do today.

Two principles hold this skill together, and they explain everything else:

1. **Actions are derived, never stored.** They are recomputed at every read
   from the registries and the task database, with a stable
   identifier pointing back at the record of origin. Moving a case forward
   makes its action disappear: there is nothing to tick anywhere else, and
   therefore no second list to maintain.
2. **A status says where things stand; an event says what happened.** Stocks
   are counted on statuses, cumulative results on events. This is what keeps
   a fact that actually happened counted after the entry is closed.

## To read before acting

- `config/objectives.yaml` - **authoritative** on the objectives, the period
  and the targets, including whether a target is committed or still
  "to confirm"
- `docs/SOURCES-OF-TRUTH.md` - who writes what, and who is right in case of a gap
- `context/my-business.md` and `context/my-voice.md` - before writing any
  message to a contact

## The status snapshot

```bash
python .claude/skills/monitoring/scripts/monitoring.py actions --identity <space>
python .claude/skills/monitoring/scripts/monitoring.py metrics
python .claude/skills/monitoring/scripts/monitoring.py snapshot   # everything, one view
```

Actions come out sorted by real urgency: overdue items first, then the
tracking entries (once a contact is made, a clock is running), and finally
free tasks.

**Present the status per identity, never the two blended.** An action whose
identity was never settled appears in neither space: it is counted apart, and
it should be re-attached rather than left floating.

## The tracking registry

`data/tracking.json`, declared in `lib/acaos/paths.py` (`TRACKING_REGISTRIES`):
identifier, identity, contact, organization, opportunity, status, certainty,
dated events, last exchange, next action, deadline, outcome, references.
No domain field: what a space needs beyond these goes in `notes` or in a
reference.

This is **not a CRM**: no scoring, no segmentation, no sequence. Just enough
to know who was approached, when, what should follow, and how it ended.

```bash
# what awaits an action
python .claude/skills/monitoring/scripts/tracking.py due

# open a lead
python .claude/skills/monitoring/scripts/tracking.py add --registry tracking \
    --id example-contact --organization "Example Org" --identity <space> \
    --opportunity "first exchange" --certainty probable

# record a fact, once it has actually happened
python .claude/skills/monitoring/scripts/tracking.py event --registry tracking <id> \
    --type confirmed --detail "next step agreed"
```

Events: `created`, `contacted`, `reply`, `exchange`, `confirmed`, `closed`.
Outcomes: `won`, `lost`, `withdrawn`, `no_answer`, `duplicate`, `unknown`.

## Rules

- **Never contact anyone.** This skill prepares and records; the user sends.
  A `contacted` event is written **after** the message has actually left,
  never when it is merely drafted.
- **Never invent a data point.** An unknown date stays empty: it never becomes
  zero, nor "today". A lead you are not sure about carries
  `certainty: to_verify`, and this shows in every view.
- **The identity is mandatory and explicit** on every entry: one space of
  `config/spaces.yaml`. Never two, never empty.
- **Never enter a derived field.** `last_exchange` and `next_action` are
  recomputed; writing them by hand produces a value that turns false as soon
  as the entry moves.
- **Do not create a parallel action list.** If an action is missing, the
  derivation in `lib/acaos/actions.py` is what needs fixing, not a note
  beside it.
- Free tasks remain the exception, in `data/tasks.db` via the `task-manager`
  skill: they have no owner anywhere else.

## When something looks wrong

```bash
python scripts/healthcheck.py --format text
```

A number that does not match what the user has in mind is either a missing
data point or a regression. The two commands above tell you which.
