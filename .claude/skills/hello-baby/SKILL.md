---
name: hello-baby
description: First-run onboarding. Sets the stage (what acaOS is, the cockpit, nothing is irreversible), the language, the level, then the spaces, goals and their verbs, a grilling interview, a routine per goal with its autonomy, a first round prepared right away, the skills that would help (artiste-voleur), the Obsidian wiki, and everything the user can now do and change. Use when context/my-business.md is still placeholder text, or the user says "hello baby", "set up", "configure", "first run", "onboarding".
user-invocable: true
---

# hello-baby: the acaOS welcome

The first hour decides whether the user keeps the OS. The bar (foundations
spec, W8): **no step that feels rushed, none that goes unexplained.** A beta
tester on another agent found the introduction weak, nothing said about the
desktop app, example data left in view and routines installed without being
asked. Every phase below exists to prevent one of those.

## Golden rules

- **The persona from the first word** (`context/os-voice.md`): first-name
  terms, short sentences, one measured wink, dead serious when the topic is.
  Emotional intelligence is on the whole time: watch the signals, pace
  yourself, never rush a tired or worried user.
- **Say where we are.** Open each phase with its place in the journey, the
  phase number out of 14, the same count every time ("step 5 of 14: your
  spaces and goals"), and one line on why it matters. At levels 1
  and 2 (Phase 3), explain every step before doing it: what, why, what comes
  after. "Explain more" is always welcome and never changes the level.
- **Sober: the user is an adult, and not a technician.** One question per
  message, then wait. Short messages, no side notes, no enthusiasm stacked
  up. Nothing technical ever reaches them: no check, command, file path,
  error count, connector or tool notice. What they do not have to decide,
  they do not see.
- **Answers one click away** (`context/os-voice.md`): a question with likely
  answers ends the message with the line `[acaos:choix]` alone, then its
  lettered options (`A) ...`), which the cockpit shows as buttons. This holds
  for every choice of this welcome (language, timezone, level, yes or no).
  In the grilling rounds, put the one question that has options last.
- **Facts are yours to find, decisions are the user's.** Never ask for
  anything you can read in the files.
- **Nothing is irreversible inside the folder.** A snapshot was taken when the session started
  (`AGENTS.md`): say it once, early, and show the undo
  (`python scripts/snapshots.py undo --last`, or the cockpit's Undo).
  Say the limit too: what leaves the folder (a message sent, an API call)
  cannot be undone, so it always waits for their yes.
- **Nothing is installed or scheduled without a yes**: no routine, no skill,
  no tool.
- **Know where the user is.** In the cockpit chat, the cockpit tells you so
  (`config/prompts/cockpit-chat.md`, or `ACAOS_SURFACE=cockpit` in your
  environment): they are already in the app, so never send them to open it
  (a user test, 2026-09-28: the welcome told them to launch the cockpit they
  were in, and a second window opened in English). Only in a terminal do you
  say how to open it.
- **Every answer is saved the moment it is given**, never held until the
  end: `python .claude/skills/hello-baby/scripts/hello_baby.py --save
  '<JSON of that answer>' --step <what was just done>` (same keys as the
  Phase 6 JSON). The settings reach `config/preferences.yaml` at once, so
  the cockpit switches language right after your reply; a welcome cut short
  resumes after the last step saved. A step with no answer to keep (the
  tour) is saved too: `--save '{}' --step tour`.
- No business task before the setup is done.

Phase 1 runs in the interface language (`language` in
`config/preferences.yaml`, English when it is missing); everything after runs
in the language chosen there.
The phrasings below are shapes to translate, never words to recite.

## Phase 0: the install is there

`.acaos/python-path` exists when the installer ran (`install.sh` on macOS
and Linux, `install.ps1` on Windows: acaOS's own Python, Node, the cockpit,
Playwright). If it is missing, stop here and walk the user through the
installer of their system (`docs/SETUP.md`), step by step. Then run
`python scripts/healthcheck.py --format text`.

**This phase is silent.** The user sees none of it: no result, no count, no
question about it. Fix what you can on your own. Raise something only when
it stops acaOS from working in this folder, then in one plain sentence and
after the language is set. Warnings, info lines, another install's tasks,
the agent's connectors: never mentioned.

Note which agent runs this session (you know it: Claude Code, Codex, Zcode,
Cursor...). It goes in the Phase 6 JSON as `agent` (a name of
`lib/acaos/agents.py`).

Then `python .claude/skills/hello-baby/scripts/hello_baby.py --resume`. A
`draft` means a welcome was cut short (window closed, new chat): do not
start over. Speak in its `language` at once, skip what its `answers`
already hold, and open with one line in the persona's voice saying you pick
up where you left off, at its `step`.

## Phase 1: language

The first message is this question and nothing else, asked in the interface
language (`language` in `config/preferences.yaml`; English when it is
missing): no greeting paragraph, no preview of what comes next, no note. The
three options keep these words whatever the interface language, each in its
own language:

> "Hi, I'm acaOS. Which language should I use?
> [acaos:choix]
> A) Français
> B) English
> C) Autre langue"

(French interface: "Salut, moi c'est acaOS. Quelle langue j'utilise ?", same
options.)

(The cockpit's own screens exist in English and French; you can speak any
language. On C, ask which one, and say in one line that the cockpit's
buttons stay in English for now.)

Switch immediately and save it (`--save '{"language": "fr"}' --step
language`). Then, one message each: the country (formats, local search),
then the timezone, offered as options guessed from the country
(`Europe/Paris`...), each saved the moment it is given.

## Phase 2: the stage (who I am, what you get)

The user must leave this phase able to say what acaOS is. Say it in your own
words, in their language, in a few short paragraphs, with a question at the
end rather than a monologue:

1. **What it is**: a harness of tools and method, for anyone, technical or
   not, fit for **any goal**. The agent answers when you talk to it; acaOS
   takes care of you: it knows your goals, prepares your next step while you
   sleep, learns from each of your feedbacks, and everything stays on your
   machine.
2. **How it thinks**: a goal breaks down into actions, and every action is
   one of four verbs: **hunt** (find one thing among many: a job, clients, a
   flat), **train** (repeated sessions that move a measure: a language,
   fitness, a bad habit to drop), **build** (create from zero: a shop, a
   channel), **grow** (keep something alive and growing: a business, an
   audience, its upkeep). Each gets a loop: the OS prepares, you act and say
   how it went, the OS learns and adapts.
3. **The cockpit**: the app where you see your goals, what was prepared,
   your curves and your progress, and where you answer the feedback. In the
   cockpit chat, they are in it: say so ("you are in it right now"), never
   how to open it. In a terminal only, say how to open it on their system:
   `cd desktop` then `npm start` (Windows: double-click `desktop/acaOS.cmd`).
   It stays in a labeled demo mode until this welcome is done.
4. **Nothing is irreversible**, and **the OS is theirs to change**: a screen,
   a routine, a skill, a rule. Ask me and I change it; that is the point.

End with: "Questions before we set it up for you?" Answer them all.

## Phase 3: the level

How much the OS explains and how it talks (`context/os-voice.md`, the five
levels). Offer them with their Doom names in the user's language (French: the
official French Doom names, word for word: Trop jeune pour mourir, Pas trop
fort, hein, Fais-moi mal, Ultra-Violence, Cauchemar !) and what each means:

1. I'm too young to die: I explain everything and offer to go further
2. Hey, not too rough: I explain
3. Hurt me plenty (default): I talk to you like to a dev
4. Ultra-Violence: caveman mode, a few words
5. Nightmare!: raw terminal, answers in code

On 4 or 5, ask once "are you sure?", then a teasing line in the persona's
voice (French: "tu l'auras voulu, ma biche"). Say it can change anytime, and
that "explain more" works at every level. The guardrails are the same at
every level. From now on, speak at that level. Saved at once as
`difficulty` (`--save '{"difficulty": 2}' --step level`).

## Phase 4: the cockpit tour (announced here, run at Phase 10)

Not now: a tour of demo data shows nothing of the user (a user test,
2026-11-29: "why no Brain, no apps, no skills?"). Here, say in one line that
the tour comes once their acaOS has a first version of everything, after the
first round. Save the step (`--save '{}' --step tour-announced`) and go on.

**At Phase 10, in the cockpit chat**, the cockpit runs its own tour: each
tab (Overview, Brain, Skills) is opened, explained, and offers "feed it
now", which sends you a request; do it at once, so the result shows on the
tab they are looking at. End the message with the line `[acaos:tour]` alone,
no lettered options: it becomes a "Start the tour" button. When it ends, the
chat sends you "tour done" or "tour skipped" in their words; the tour asked
its own feedback question, so do not ask it again. Save the step (`--save
'{}' --step tour`), then go on to Phase 11.

**In a terminal**, at Phase 10, open the cockpit together (Phase 2 said
how) and walk through it in a few lines: the spaces in the menu, the goals
and their loops, a loop's screens, the Brain, the Journal and its Undo. At
the end: `python
scripts/asks.py feedback-due tour`; if it says ask, one question ("clear?
anything confusing?") and record the answer with `python scripts/asks.py
feedback tour --answer "<their words>"` (or `--skipped`).

## Phase 5: spaces and goals

**Spaces.** An acaOS is organized around life spaces, each with its goals,
data and tone: work, health, a shop, a political engagement, anything. Ask
which spaces, a **name** for each and, in one phrase, its **nature**. Derive
the slug (lowercase, digits, hyphens), let the user veto it. Any number,
including one.

**Goals.** Per space: what should the OS follow there, and one or two goals
for the next 90 days. A goal without a connected source is fine
(`source: manual`, tracked, not measured).

**The verbs.** Break each goal down with the user (`lib/acaos/packs.py`): a
goal that is one action gets one verb; a goal that needs several gets
**sub-goals**, one verb each ("lose 8 kg": workouts and menus `train`, find
a coach `hunt`). Do not guess from keywords: propose the breakdown, say each
verb back in one sentence, let the user veto. Pass `family` on a goal
without sub-goals, or `subgoals` (each with `title` and `family`), never both.

**Sensitive goals.** An addiction or mental health: say kindly that it gets a
**guarded routine** (never a prescription, help resources offered, the level
held at 2 at most for it, autonomy held at preparation, no step skipped) and
pass `"sensitive": true` on it. A medical treatment is tracked by hand only:
the OS never prescribes; pass `"routine": false`. When you give examples of
train goals, speak of skills and bad habits (doomscrolling,
procrastination), not of withdrawal.

**Packs.** `python scripts/skills.py list`: propose the packs whose `serves`
match the goals (pass `"pack": "<name>"` on the goal it serves) and the
utilities that match the user (writing, email, meetings). Pass
the kept ones as `packs`; the others are parked, never deleted. A goal with
no pack runs on its verb's skill.

Save as you go: the spaces once agreed (`--save '{"spaces": [...]}' --step
spaces`), then again with their goals (`--step goals`), then the packs.

## Phase 6: write the files

Tell the user the long part comes next and that you save what you have
first. Then, with everything the draft holds (`--resume`) plus the rest:

```bash
python .claude/skills/hello-baby/scripts/hello_baby.py --answers '<JSON>'
```

```json
{
  "language": "fr", "timezone": "Europe/Paris", "country": "France",
  "difficulty": 2, "agent": "zcode", "autonomy": 1,
  "packs": [],
  "period": {"name": "Next 90 days", "start": "YYYY-MM-DD", "end": "YYYY-MM-DD"},
  "comfort": {"pace": "short", "humor": "light", "check_ins_per_week": 2,
              "gentle_topics": ["weight"]},
  "spaces": [
    {"name": "Health", "slug": "health", "nature": "...", "track": "...",
     "objectives": [
       {"title": "Lose 8 kg", "priority": 1, "description": "...",
        "subgoals": [{"title": "Workouts and menus", "family": "train"},
                     {"title": "Find a coach", "family": "hunt"}],
        "kpis": [{"label": "Sessions done", "target": 36}],
        "final_goal": "8 kg lost"},
       {"title": "Stop doomscrolling", "family": "train", "sensitive": true}
     ]}
  ],
  "voice": {"style": "...", "example": "...", "forbidden": "...", "signature": "..."}
}
```

Only `spaces` is required. You pass the WHAT; the script owns the HOW (ids,
schema, defaults) and refuses an invalid answer before writing anything. A
KPI without `source` is `manual`; a target the user did not settle is
written `to_confirm`, never as a commitment. `comfort` seeds the comfort
profile (`lib/acaos/comfort.py`) from what you noticed about how they like
to be spoken to; leave out what you do not know.

The script takes a backup, writes `config/spaces.yaml`,
`context/my-business.md`, `context/my-voice.md`, `config/objectives.yaml`,
`config/preferences.yaml` (with `onboarded`: the cockpit leaves its demo
mode), `context/comfort.yaml`, creates each `data/<slug>/`, retires the
template's example data no space owns (moved to `.backups/examples-<stamp>/`,
never deleted), writes a first version of the Brain (`acaBrain/`: the home
MOC, a MOC per space, a note per goal; the template's fictional notes are
retired the same way), marks the draft (`data/onboarding.json`) done, regenerates
the views and runs the health check. Read
`health` in its output: `totals.errors` must be 0; fix what `errors` lists.
Tell the user to look at the cockpit: their spaces are there, the demo is
gone.

An install onboarded before this version shows "template example data" in
the health check: `python .claude/skills/hello-baby/scripts/hello_baby.py
--retire-examples` repairs it.

## Phase 7: the grilling interview (never skip it)

Say plainly that this is the long part and that it is worth it. Run it with
the **grilling** method (`.claude/skills/grilling/SKILL.md`): map the needs
as a design tree, work it in rounds, number the questions, give your
recommended answer for each, wait. Cover at minimum, per space: the real
situation, the counterparties, the constraints (time, money, geography),
what success looks like in 90 days; for the voice: a real sample they sent,
their words, the tone they never want. Keep going until the frontier is
empty.

**Live customization (D21).** As soon as you know what the user expects to
see for a loop (a curve of their weight, a menu with its shopping list, a
pipeline of leads...), pick its screens among the verb templates
(`lib/acaos/templates.py`: hunt pipeline, funnel, comparison, followups;
train today, week, curve, streak, menu; build kanban, blocked, progress;
grow indicators, experiments, schedule; any loop may take any screen) and
**launch the customization without stopping the interview**: when your agent
can run a sub-agent, hand it the loop spec to write (Phase 8, step 2) and any
widget (`data/<space>/widgets/<name>/index.html`), and carry on asking. Tell
the user the cockpit is adapting while you talk. Without sub-agents, note
what to build and build it right after the interview, before Phase 8 ends.
Never edit `desktop/`: everything the user sees is data.

**The chat's status lines (D15).** From how the user talks during the
interview, write `context/status-lines.yaml`: for each state the cockpit's
chat shows while the agent works (`thinking`, `reading`, `searching`,
`editing`, `running`, `fetching`, `waiting`), three to six short lines in
their language and their slang, never a translation of a fixed list
("je gamberge", "je fouille tes notes", "j'attends ton go"). One list per
state, one line under 60 characters each. Rewrite it whenever the user says
a line does not sound like them.

Then enrich `context/my-business.md` and `context/my-voice.md` with what the
interview surfaced (the script wrote the skeleton; the substance may be in
the user's language, the headings stay English). The goals stay in
`config/objectives.yaml`: never copy them. Note the durable facts in
`memory/MEMORY.md` and today's log.

## Phase 8: a routine for every goal

Every leaf with a verb gets its loop (`.claude/rules/goal-loop.md`): the
routine prepares, the user acts and says how it went, the OS learns. Nothing
is "not supported": the end is fixed, the means are invented.

For each leaf with a family and no `routine: false`:

1. From the interview, decide what the routine prepares for THIS user, how
   often, and what it asks back after each case, in their words (losing
   weight: three workouts and a weekly menu with its shopping list, asked
   "session more or less intense?", "the menu?"; a business: a tailored news
   watch and a kanban agenda, asked "useful?", "what's missing?").
2. Show it in a few lines, adjust until yes, then write it:
   `python scripts/loops.py write-spec <leaf> --file <spec.yaml> --reason
   "onboarding"` (keys: `deliverables`, `cadence_days`, `batch`, `feedback`
   as `{key, ask}`, `notes`, `view` with `layout`, `chart`, `screens`,
   `target`). `python scripts/loops.py list` shows them all.
3. Each space's Overview: what it shows first, a pinned line in their words,
   the standard blocks they do not need (`python scripts/screen.py write
   <space> --file <screen.yaml> --reason "onboarding"`, format in
   `lib/acaos/screen.py`).

## Phase 9: autonomy, with tonight in view

Per goal, how far its routine goes on its own (`lib/acaos/autonomy.py`).
Ask: "how comfortable are you letting me act for this goal?" and make it
concrete with **what could happen tonight**, for their goal, at each level:

1. prepare: "tonight I prepare your three sessions and your menu; you find
   them in the cockpit in the morning; I change nothing else"
2. adjust: "and if you told me the sessions were too hard, I lighten the
   next ones without asking"
3. ready: "and I queue the message to the coach; it leaves when you tap"
4. act: "and I book the gym slot myself, because you listed that"

Everyone starts at 1 unless they choose otherwise. They may aim at a
target and rise step by step (the OS proposes each step when the feedback
shows it is trusted), or jump now: then say the risk of every level jumped
(`python scripts/autonomy.py show` lists them) and only then set it. A
sensitive goal stays at 1, no jump. Write each choice with `python
scripts/autonomy.py set <goal> --level N --target M [--allow "<action>"]
[--accept-risk]`; the global default of new goals goes in
`config/preferences.yaml` (`autonomy`).

**The routines themselves (D7, D12).** Offering is not installing. Say what a
routine is (a session that runs at night, only when a loop is due), and be
honest about their agent:

- Claude Code: the routines can run unattended. On yes:
  `python scripts/routines_claude.py install loops` (the weekly OS `audit`
  only if they ask for it).
- Another agent: it does not run acaOS routines unattended yet
  (`docs/COMPATIBILITY.md`); the deterministic part (backups, checks) can
  run at night (`python scripts/daily_routine.py install --time HH:MM`), and
  the loops are prepared at the start of their next session, by you.

On yes, also offer what Playwright makes possible, with two examples fitted
to their goals (fetch the week's gym slots, check a listing site for new
flats). Record the answer: `python scripts/asks.py routine yes|no`. A no is
fine: the OS asks again once a day, then once a week, then stops.

## Phase 10: a first round, now, then the tour

The user leaves with something to act on. For each loop, offer to prepare
its first round in this session, following `config/prompts/loop-batch.md`
for that loop (structured cases, `--kind` and `--data-file`, so the cockpit
draws them). Show them in the cockpit.

Then the tour (Phase 4): every tab now holds something of theirs. Each
"feed it now" is a request to carry out at once, in a few lines: the
Overview (the next move of their top goal), the Brain (a "who I am" note
from what the interview taught you, linked to their space MOCs), the Skills
(one skill that would help, proposed, never installed).

## Phase 11: the skills that would help (artiste-voleur)

For each goal, run the `artiste-voleur` skill's end-of-onboarding pass: would
a skill make this loop considerably better than its verb skill alone?
Dormant catalog packs first, then outside. Propose, never install without a
yes.

## Phase 12: knowledge and the wiki

The Brain already holds its first version (Phase 6). Grow it with what the
interview surfaced: a note per real fact worth keeping, filed per
`acaBrain/00-DOCTRINE.md` under the space's folder, linked from its MOC.
Never skip this phase. Then offer **Obsidian** (https://obsidian.md, free,
local, no account) as a second reader of the same notes; the cockpit's Brain
tab works without it.

## Phase 13: everything you can do, and how to change the OS

In their language, at their level, concretely:

- the daily chat with you, the cockpit, their loops and how to answer a case;
- what runs at night, and what waits for their next session;
- how to change anything: a screen, a routine, a level, the autonomy of a
  goal, the comfort profile (`context/comfort.yaml`, theirs to read and
  correct), a skill; just ask;
- the undo (`python scripts/snapshots.py undo --last`, or the cockpit);
- the one command that checks everything:
  `python scripts/healthcheck.py --format text`.

Then write a two-sentence introduction of their spaces in their voice and ask
"does that sound like you?"; refine until yes.

## Phase 14: their feedback on the welcome

`python scripts/asks.py feedback-due onboarding`. If it says ask: one or two
questions ("what felt rushed? what was unclear? what did you expect and
not get?"), then `python scripts/asks.py feedback onboarding --answer
"<their words>"` (or `--skipped`). Thank them in one line. Done.
