# Goal loop: the end, not the means

User rule from 2026-09-25. It applies to every goal the user sets, whatever
it is.

**The concept is fixed, the tools are not.** Every goal runs the same loop: a
routine prepares what serves the goal, the user acts and gives feedback, the
OS learns, and the loop starts again, better fitted. What the routine
prepares is never fixed in advance: it is whatever brings the user closer to
the end they stated. Invent the deliverable the goal needs; do not squeeze the
goal into a deliverable that already exists.

**How it is written:**

1. Every goal of `config/objectives.yaml` breaks down into actions, and every
   action is one of four verbs, its loop `family`: hunt, train, build, grow
   (`lib/acaos/packs.py`). The verb sits on the leaf: a goal without
   sub-goals, or each of its sub-goals. Any shape is valid, one goal on one
   verb or many goals mixing all four. The family only seeds the loop with
   defaults; it never limits it.
2. The loop's own specification lives in `data/<identity>/<objective>/loop.yaml`
   (a sub-goal: `data/<identity>/<objective>/<sub-goal>/loop.yaml`)
   (`lib/acaos/loops.py`): what it prepares, how often, and what it asks back.
   Write it for this user at onboarding (`hello-baby`), and rewrite it as the
   feedback teaches: a deliverable that is ignored is dropped, a request the
   user repeats becomes a deliverable, a question nobody answers is replaced.
   Every change is logged in the loop's `learning.json`, with its reason.
3. The feedback questions follow the deliverables, in the user's words:
   "session more or less intense?", "the menu?", "this news useful?".
4. A pack is a loop that already knows its trade. Without a
   pack, the family's skill (`.claude/skills/<family>/`) runs the loop.

**Never:** answer "the OS does not do that" to a goal. Never give two users the
same routine because they share a family. Never let a loop freeze: a loop
that stopped adapting has stopped serving.
