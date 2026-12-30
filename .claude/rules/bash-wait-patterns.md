# Bash wait patterns

Never wait for a background process by polling `pgrep -f` in a sleep loop.

## Banned, always

```bash
until ! pgrep -f "<anything>"; do sleep N; done
while pgrep -f "<anything>";   do sleep N; done
```

Both self-deadlock: the polling shell's own argv contains the pattern, so
`pgrep -f` always matches itself and the loop never exits. This froze a turn
for 12 hours on 2026-05-17. `guardrail_check.py` blocks these shapes at the
hook level; if you see that block, do not work around it.

A single-shot `pgrep -f "<pattern>"`, with no `until` or `while`, is fine. The
danger is only the looped form combined with `sleep`.

## What to use instead

1. **`run_in_background: true` on the Bash tool** (preferred). Issue the long
   command once, get control back immediately, get notified on completion.
2. **`pid=$!; wait "$pid"`** in a single Bash call, when launch and
   post-processing must chain in one shot. Keyed on the real PID, not a string.
3. **The `Monitor` tool**, only when you need to react to stdout lines as they
   arrive. For pure "wait until done", primitive 1 is lighter.
4. **A sentinel file** (`until [ -f done.flag ]; do sleep 5; done`) when the
   script writes one. Safe: the condition has nothing to do with `pgrep`.

## Also avoid

Tight polling (`sleep 1` in a loop): sleep 5 or 10 if you must poll at all.
Sleeping to let things settle after a quick command: chain properly instead.
Retry-in-sleep on a failing command: diagnose the cause.
