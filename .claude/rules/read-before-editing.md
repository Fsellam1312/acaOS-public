# Read before editing

User rule from 2026-09-21. It applies before any edit of an existing file, and
before any script that reads or rewrites one.

**Trigger:** I am about to modify, replace or parse a file. Do not charge at a
text match or a command written from memory. First observe the actual state of
the file, then write the operation.

**Record, by inspecting it (once per file per session):**

1. **Line endings**: CRLF or LF. On Windows, never assume:
   `file <path>` or a read of the file. A multi-line `old_string` fails on
   CRLF.
2. **Encoding**: UTF-8 with or without BOM, ASCII. No rewrite that changes it.
3. **Exact shape of the targeted passage**: indentation (tabs or spaces),
   trailing spaces, typographic quotes and apostrophes.
4. **Format the consumer expects**: a YAML, a JSON or a markdown table read by
   a script keeps its structure; check the script that reads it.
5. **What already exists**: the key, the section or the line may already be
   there.

**If the edit fails:** do not retry the same thing in a loop. Re-read the file,
fix the assumption (often the line endings), then redo. For a CRLF file, edit
line by line or go through a Python script that opens with `newline=''` and
preserves the original format.

**After the edit:** confirm only the targeted passage changed
(`git diff --stat`, line endings intact).
