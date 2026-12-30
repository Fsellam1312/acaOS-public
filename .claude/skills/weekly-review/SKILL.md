---
name: weekly-review
description: Structured weekly business review and planning session. Use when user says "weekly review", "let's do a review", "what happened this week", or at the start of a new week.
user-invocable: true
---

# Weekly Review

Structured review of the past week and planning for the next.

## Process

### Step 1: Gather Data

Read the past 7 days of daily logs from `memory/logs/`:
- Today's log and the 6 preceding days
- If logs don't exist for some days, note which days are missing

Read current goals, targets and their status from `config/objectives.yaml` (the sole owner of this data, see `docs/SOURCES-OF-TRUTH.md`). Never read or recreate a `goals.md` topic file under native auto-memory: an old version of this skill did, under a stale `-root-aios` path from a previous project layout, which created a competing, unmaintained copy of the same information.

Compute the actual progress against those targets with:

```bash
python .claude/skills/monitoring/scripts/monitoring.py metrics
```

This is the single canonical calculation used everywhere else in the OS (cockpit, healthcheck KPI section). Never recompute progress by hand from the logs.

Compute the week's numeric facts (one count per event of the tracking registries, as declared in `lib/acaos/model.py`) with:

```bash
python .claude/skills/monitoring/scripts/monitoring.py weekly-review
```

This reads `lib/acaos/metrics.py`'s `weekly_review()`, the same function the CLI, generated views and cockpit would use if they surfaced a weekly review. Never recompute these from `memory/logs/` text. Every rate carries its denominator or a coverage note: with no denominator this week, say "no denominator" rather than a misleading 0%. Logs remain the source for qualitative narrative (what happened, blockers, energy); never for counts.

### Step 2: Review Format

Present the review in this structure:

```markdown
## Weekly Review: [Week of Mon DD - Sun DD]

### What Happened This Week
- [Key events, meetings, decisions from logs]
- [Notable accomplishments]
- [Unexpected issues or changes]

### What Got Done
- [Completed tasks and deliverables]
- [Progress on goals from `monitoring.py metrics`]

### What Didn't Get Done
- [Tasks that slipped]
- [Why they slipped (if apparent from logs)]

### Patterns & Insights
- [Recurring themes across the week]
- [Time spent on different categories]
- [Energy observations: what drained, what energized]

### Next Week's Plan
- **Priority 1:** [Most important thing]
- **Priority 2:** [Second most important]
- **Priority 3:** [Third most important]
- **Carry-over:** [Tasks from this week that roll forward]

### Goals Check
- [Progress against the 90-day period in `config/objectives.yaml`, from `monitoring.py metrics`]
- [This week's counts and rates, from `monitoring.py weekly-review`; state the denominator or coverage alongside any rate]
- [Any goal adjustments needed?]
```

### Step 3: Consolidate Any Arbitrage

A goal or target only changes for the OS once it is written into its owning
file, never in a daily log or in native auto-memory (see
`.claude/rules/memory-protocol.md`, "Consolidating decisions").

If this review changes a target, a deadline, or a KPI's status:
1. Edit `config/objectives.yaml` directly (the owning file), replacing the old
   value rather than annotating over it.
2. Add one line to `memory/decisions.md`: the decision, today's date, and the
   fact that it landed in `config/objectives.yaml`.
3. Run `python scripts/consolidate.py` and `python scripts/healthcheck.py` to
   confirm nothing else still references the old value.
4. Create next Monday's daily log template with the priorities.

If nothing changes, say so explicitly rather than rewriting the file to
restate the same values.

## Script

No dedicated script lives inside this skill. Numeric facts come from
`.claude/skills/monitoring/scripts/monitoring.py` (`metrics` for the 90-day
goals, `weekly-review` for the week's counts); both call into
`lib/acaos/metrics.py`, the OS's single calculation. Log-pattern narrative
analysis is done by reading `memory/logs/` directly.

## Rules

- Be honest about what didn't get done; don't spin it
- If logs are sparse, note this and suggest better logging habits
- Keep the review concise; scannable in 5 minutes
- The planning section is the most important output; make it actionable
