#!/usr/bin/env python3
"""
Hook: Guardrail Check (PreToolUse Hook)
Purpose: Block dangerous commands before they execute.
Trigger: Runs before every Bash tool use.

Exit code 0 = allow the command
Exit code 2 = block the command (with reason on stdout)
"""

import fnmatch
import json
import posixpath
import re
import shlex
import sys
import unicodedata
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(PROJECT_ROOT / "lib"))
try:
    from acaos import outcome, runs
except Exception:
    outcome = runs = None

# 2026-11-28 audit: the secret files, read or copied through a shell
# (cat .env, Get-Content .env, cp .env x). The Read/Edit/Write tools are
# covered by the deny rules of .claude/settings.json; this covers the shell.
# .env.example is a template, never a secret.
SECRET_FILE_RE = re.compile(
    r'(?<![\w-])\.env(?:\.(?!example\b)[\w.-]+)?(?![\w.-])'
    r'|(?<![\w-])(?:credentials|token)\.json\b',
    re.IGNORECASE,
)

# Loop forms that poll with `pgrep -f` self-deadlock because the polling shell's
# own argv contains the pattern, so pgrep always returns a match and the loop
# never exits. See .claude/rules/bash-wait-patterns.md (2026-05-18 incident).
PGREP_WAIT_LOOP_RE = re.compile(
    r'(?:until\s+!\s*|while\s+)pgrep\s+-[a-z]*f\b',
    re.IGNORECASE,
)

# Commands that should ALWAYS be blocked
BLOCKED_PATTERNS = [
    "rm -rf /",
    "rm -rf ~",
    "rm -rf .",
    "git push --force",
    "git push -f",
    "git reset --hard",
    "DROP TABLE",
    "DROP DATABASE",
    "DELETE FROM",         # Without WHERE clause protection
]

# Files that should never be deleted or overwritten
PROTECTED_FILES = [
    ".env",
    "credentials.json",
    "token.json",
    "CLAUDE.md",
    "memory/MEMORY.md",
]

# P1-78 (J04h, diff minimal) : sudo, env, command, nice, nohup,
# time, xargs, timeout N, VAR=, \rm, /bin/rm, et un guillemet ou un crochet
# avant rm (bash -c 'rm -r x').
RM_SEGMENT_RE = re.compile(r"""(?:^|[;&|(`'"\[,]|\$\()\s*(?:(?:sudo|command|env|nice|nohup|time|xargs|timeout\s+\S+|\w+=\S*)\s+)*\\?(?:/\S*/)?rm\b([^;&|)`'"]*)""", re.IGNORECASE)


# P2-218 (J04h): under the PowerShell tool, `rm` is Remove-Item and a flag is a
# parameter name, matched by prefix (-r, -re, -Rec of Recurse), not a set of
# letters: -Force holds an r and an f, but it is not -Recurse.
# P2-228 (J04i): PowerShell reads an en dash (U+2013) or an em dash (U+2014)
# before a parameter name as a dash (probe in real pwsh).
# P2-233 (J04j): so is U+2015, the horizontal bar. Source: PowerShell
# CharTraits.cs IsDash ('-', U+2013, U+2014, U+2015), cited with
# a real pwsh probe (GRILL-CODEUR-JALONS.md:4648). U+2012 and U+2212 are not
# dashes there.
PS_DASHES = ("\u2013", "\u2014", "\u2015")


def _ps_dash(word: str) -> str:
    """The word with a leading typographic dash written as "-"."""
    return "-" + word[1:] if word[:1] in PS_DASHES else word


def _ps_param(arg: str) -> str:
    """The PowerShell parameter name of a word (`-Rec:$true` gives "rec"), or ""."""
    arg = _ps_dash(arg)
    if not arg.startswith("-") or arg.startswith("--") or len(arg) < 2:
        return ""
    return arg[1:].split(":", 1)[0].lower()


def _ps_recurse(arg: str) -> bool:
    """-Recurse or one of its prefixes, nothing else: -ReadOnly, -ErrorAction,
    -Verbose, -ProgressAction are not -Recurse. P2-225 (J04i): the strict mode
    that also counted any short flag holding an r is gone; `-rf` is still
    caught by mass_deletion when rm is the PowerShell verb (a word starting
    with -r). P2-230 (J04j): inside quotes (bash -c "rm -rf x"), rm is a POSIX
    rm and is_recursive_force_rm applies the Bash rule."""
    name = _ps_param(arg)
    return bool(name) and "recurse".startswith(name)


def _ps_depth(arg: str) -> bool:
    """-Depth or any prefix of it, -d included: on Get-ChildItem it implies
    -Recurse (P2-228). P2-232 (J04j): pwsh 7.6.8 reads -d as -Depth, not as
    -Directory (real probe: gci m -d 1 -File | ri deletes)."""
    name = _ps_param(arg)
    return len(name) >= 1 and "depth".startswith(name)


def _ps_whatif(arg: str) -> bool:
    """-WhatIf (or a prefix, or its alias -wi), bare or written :$true:
    Remove-Item then only says what it would delete. P2-224 (J04i): any other
    value (-WhatIf:0, -WhatIf: $false, -WhatIf:([bool]0)) may delete, so the
    switch counts as off."""
    name = _ps_param(arg)
    if not name or not ("whatif".startswith(name) or name == "wi"):
        return False
    return ":" not in arg or arg.split(":", 1)[1].lower() == "$true"


def _ps_whatif_on(raw_words: list, words: list) -> bool:
    """P2-238 (J04k): a -WhatIf counts only if the same word comes out with and
    without quote handling (a"b -WhatIf c" is one value) and no { or comma
    comes before it (-Exclude { -WhatIf }, -Exclude x, -WhatIf)."""
    for i, word in enumerate(raw_words[1:], 1):
        if any("{" in w or "," in w for w in raw_words[1:i]):
            return False
        if _ps_whatif(word) and word in words:
            return True
    return False


def _inside_quotes(text: str) -> bool:
    """P2-237 (J04k): True when the end of text sits inside an open ' or "
    string. A backtick outside single quotes escapes the next character."""
    quote, escaped = "", False
    for char in text:
        if escaped:
            escaped = False
        elif char == "`" and quote != "'":
            escaped = True
        elif quote:
            quote = "" if char == quote else quote
        elif char in "'\"":
            quote = char
    return bool(quote)


def is_recursive_force_rm(command: str, powershell: bool = False) -> bool:
    """True when an `rm` is recursive, with or without force, on any target.

    Flags can be combined (-rf, -fr, -Rf), split (-r -f) or long
    (--recursive --force), in any order. P1-78 (J04h): -r alone is enough,
    acceptEdits approves rm in the working folder without any rule.
    P2-230 (J04j): under PowerShell, an rm right after a quote is the rm of a
    POSIX shell (bash -c "rm -rf x", sh -c 'rm -Rf x'): the Bash rule applies,
    on top of the PowerShell one. P2-237 (J04k): the same for an rm anywhere
    inside an open string (bash -c "echo x; rm -rf x").
    """
    for match in RM_SEGMENT_RE.finditer(command):
        args = match.group(1).split()
        quoted = (match.group(0).lstrip()[:1] in ("'", '"')
                  or _inside_quotes(command[:match.start(1)]))
        if powershell and not quoted:
            if not any(_ps_whatif(a) for a in args) and any(_ps_recurse(a) for a in args):
                return True
            continue
        recursive = force = False
        for arg in args:
            if arg == "--recursive":
                recursive = True
            elif arg == "--force":
                force = True
            elif arg.startswith("-") and not arg.startswith("--"):
                recursive = recursive or "r" in arg.lower()
                force = force or "f" in arg.lower()
        if recursive:
            return True
        if powershell and not any(_ps_whatif(a) for a in args) and any(_ps_recurse(a) for a in args):
            return True
    return False


# A command line split into its simple commands: `a && b; c | d` gives four
# segments. Enough to spot a verb and its flags, never a full shell parser.
SEGMENT_SPLIT_RE = re.compile(r'&&|\|\||[;|&\n]|\$\(|`')

# Inline Python: `python -c`, a heredoc, or a pipe into python. The Bash
# permission allows `python:*`, so without this check any deletion refused in
# shell passes as one line of Python.
PY_INLINE_RE = re.compile(
    r'(?:^|[\s;&|(])(?:python[0-9.]*|py)(?:\.exe)?\b[^;&|\n]*?(?:\s-c\b|<<|\s-(?=\s|$))'
    r'|\|\s*(?:python[0-9.]*|py)(?:\.exe)?\b',
    re.IGNORECASE,
)
PY_DESTRUCTIVE_RE = re.compile(
    r'\bshutil\.rmtree\b|\bos\.(?:remove|unlink|rmdir|removedirs)\b'
    r'|\.unlink\s*\(|\.rmdir\s*\(',
)

# Fallback when the analysis itself fails: a command that merely looks
# destructive is refused rather than waved through.
DESTRUCTIVE_HINT_RE = re.compile(
    r'\b(?:rm|rmdir|rd|del|erase|remove-item|rmtree|unlink|shred|drop|delete|'
    r'truncate|clean|reset)\b|--force\b',
    re.IGNORECASE,
)


SEPARATORS = {";", "&", "&&", "|", "||", "\n", "(", ")", ";;", "|&"}


def _segments(command: str) -> list:
    """Split on shell separators outside quotes: a quoted commit message that
    mentions `git clean -fdx` on a line of its own is text, not a command."""
    return [words for words, _ in _segments_in_pipelines(command)]


# P2-218 (J04h): what ends a pipeline. A pipe (| or |&) and parentheses keep
# the segments in the same pipeline: `ri (gci -r x)` is still one.
PIPELINE_ENDS = {";", "&", "&&", "||", "\n", ";;"}


def _segments_in_pipelines(command: str, posix: bool = True) -> list:
    """The segments of `_segments`, each with the number of its pipeline.
    P2-231 (J04j): posix=False keeps the quotes around a word, to tell a
    quoted value (-Exclude '-WhatIf') from the switch itself."""
    lexer = shlex.shlex(command, posix=posix, punctuation_chars=";&|()\n")
    lexer.whitespace = " \t\r"
    lexer.whitespace_split = True
    try:
        tokens = list(lexer)
    except ValueError:
        # Unbalanced quotes: fall back to a plain split, stricter on purpose
        # (one pipeline for all).
        return [(seg.split(), 0) for seg in SEGMENT_SPLIT_RE.split(command) if seg.strip()]
    segments, current, pipeline = [], [], 0
    for token in tokens:
        if token in SEPARATORS or set(token) <= set(";&|()\n"):
            if current:
                segments.append((current, pipeline))
            current = []
            if token in PIPELINE_ENDS or not set(token) <= set("|()"):
                pipeline += 1
        else:
            current.append(token)
    if current:
        segments.append((current, pipeline))
    return segments


# P2-213 (J04f): under the PowerShell tool these are aliases of Remove-Item
# (rm, del, erase, rd, rmdir, ri), and gci / ls / dir list what a pipe into
# them deletes. Words are compared lowercased, so the case does not matter.
PS_REMOVE_ALIASES = {"remove-item", "ri", "rm", "del", "erase", "rd", "rmdir"}
PS_LIST_ALIASES = {"get-childitem", "gci", "ls", "dir"}


def mass_deletion(command: str, powershell: bool = False) -> str:
    """Name the mass-deletion form found in the command, or return "".

    Covers what the literal patterns miss: `find -delete` or `find -exec rm`,
    `git clean -f`, Windows `Remove-Item -Recurse -Force` and `rd /s /q`, and
    deletions written as inline Python.
    """
    segments = _segments_in_pipelines(command)
    # P2-231 (J04j): the same segments with their quotes; if they do not line
    # up, no -WhatIf counts (stricter on purpose).
    raw = _segments_in_pipelines(command, posix=False)
    if len(raw) != len(segments):
        raw = [([], 0)] * len(segments)
    for index, (words, pipeline) in enumerate(segments):
        lowered = [w.lower().strip("'\"") for w in words]
        if lowered[0] == "sudo" and len(lowered) > 1:
            lowered = lowered[1:]
        verb, args = lowered[0], lowered[1:]
        if powershell and verb in PS_REMOVE_ALIASES and _ps_whatif_on(raw[index][0], words):
            continue  # P2-218: -WhatIf deletes nothing. P2-231: '-WhatIf', quoted, is a value.
        if verb == "find" and ("-delete" in args or any(
                w in ("-exec", "-execdir", "-ok", "-okdir") and i + 1 < len(args)
                and args[i + 1] in ("rm", "/bin/rm", "shred")
                for i, w in enumerate(args))):
            return "`find` that deletes what it finds"
        if verb == "git" and "clean" in args:
            flags = args[args.index("clean") + 1:]
            if "--force" in flags or any(
                    f.startswith("-") and not f.startswith("--") and "f" in f
                    for f in flags):
                return "`git clean --force` deletes untracked files for good"
        # -Recurse alone already empties a whole folder without asking: the
        # PowerShell that Claude Code runs on Windows (2026-09-28).
        if verb in ("remove-item", "ri") and any(_ps_dash(w).startswith("-r") for w in args):
            return "`Remove-Item -Recurse`"
        if verb in ("rd", "rmdir", "del", "erase") and "/s" in args and "/q" in args:
            return "`{} /s /q` deletes recursively without asking".format(verb)
        if powershell and verb in PS_REMOVE_ALIASES:
            if any(_ps_dash(w).startswith("-r") for w in args):
                return "`{} -Recurse` (Remove-Item) deletes a whole folder".format(verb)
            # P2-218: only a listing of the same pipeline feeds the deletion,
            # and -ReadOnly is not -Recurse.
            listed = [[w.lower() for w in s] for s, p in segments
                      if s and s is not words and p == pipeline]
            if any(s[0] in PS_LIST_ALIASES and any(_ps_recurse(w) or _ps_depth(w) for w in s[1:]) for s in listed):
                return "a recursive listing piped into `{}` (Remove-Item)".format(verb)
    if PY_INLINE_RE.search(command) and PY_DESTRUCTIVE_RE.search(command):
        return "a deletion written as inline Python"
    return ""


# P2-235 (J04j): the files of PROTECTED_FILES that sit in a folder, so a
# wildcard can name them (memory/*.md deletes memory/MEMORY.md in pwsh 7.6.8,
# real probe preuves/j04j/sonde/flat2.py).
PROTECTED_IN_FOLDER = [p.lower().split("/") for p in PROTECTED_FILES if "/" in p]


# J04k, point 4: in acaBrain/, at any depth, only the
# doctrine and the maps of content; the agent writes the other pages.
ACABRAIN_DOCTRINE, ACABRAIN_MOC = "00-doctrine.md", "_moc-*.md"


def _names_acabrain_core(parts: list) -> str:
    """acaBrain/**/00-DOCTRINE.md or acaBrain/**/_MOC-*.md when the lowered
    path parts (or their wildcards) can name one, else ""."""
    if len(parts) < 2 or not any(fnmatch.fnmatchcase("acabrain", p) for p in parts[:-1]):
        return ""
    name = parts[-1]
    if fnmatch.fnmatchcase(ACABRAIN_DOCTRINE, name):
        return "acaBrain/**/00-DOCTRINE.md"
    if fnmatch.fnmatchcase(name, ACABRAIN_MOC) or fnmatch.fnmatchcase("_moc-.md", name) \
            or name.startswith("_moc"):
        return "acaBrain/**/_MOC-*.md"
    return ""


def _names_protected(word: str) -> str:
    """The protected file that a path or wildcard names by its last
    segments (case ignored, / or \\, a -Path:value counted), or ""."""
    word = word.strip("'\"")
    if _ps_dash(word).startswith("-"):
        if ":" not in word:
            return ""
        word = word.split(":", 1)[1].strip("'\"")
    parts = [p for p in word.lower().replace("\\", "/").split("/") if p not in ("", ".")]
    for protected in PROTECTED_IN_FOLDER:
        tail = parts[-len(protected):]
        if len(tail) == len(protected) and all(
                fnmatch.fnmatchcase(name, pattern) for name, pattern in zip(protected, tail)):
            return "/".join(protected)
    return _names_acabrain_core(parts)


# J04l (P2-243): a deletion verb and MEMORY.md, 00-DOCTRINE.md
# or _MOC-*.md by name, in any folder, whatever the prefixes or the cd forms.
CORE_NAME_RE = re.compile(r"(?i)(?<![\w.-])(?:memory|00-doctrine|_moc-[\w*?.-]*)\.md(?![\w.-])")
DELETE_VERB_RE = re.compile(r"(?i)(?<![\w.-])(?:rm|unlink|shred|remove-item|ri|del|erase|rd|rmdir)(?![\w.-])")


# J04k, point 3: the commands that change the working directory in the line.
CD_VERBS = {"cd", "set-location", "sl", "pushd", "chdir"}


def _absolute(path: str) -> bool:
    return path.startswith(("/", "~")) or re.match(r"[a-zA-Z]:/", path) is not None


def _cd_target(args: list, here: str) -> str:
    """J04k, point 3: the folder a cd (or Set-Location ...) moves to, from
    here; "" when unknown (no argument, cd -, a variable is kept as text)."""
    target = ""
    for arg in args:
        if _ps_dash(arg).startswith("-"):
            if ":" in arg:
                target = arg.split(":", 1)[1]
                break
            continue
        target = arg
        break
    target = target.strip("'\"").replace("\\", "/")
    if not target:
        return ""
    if _absolute(target):
        return posixpath.normpath(target)
    return posixpath.normpath(here + "/" + target) if here else ""


def protected_target(command: str, powershell: bool = False, cwd: str = "") -> str:
    """P2-235 (J04j): the protected file that a deletion names, directly or
    through a listing piped into it (PowerShell), or "". J04k, point 3: a
    relative path is also read from the working directory, which starts at
    the cwd of the hook input (or the project when absent) and follows cd."""
    verbs = PS_REMOVE_ALIASES if powershell else {"rm", "unlink", "shred"}
    segments = _segments_in_pipelines(command, posix=False)
    here = posixpath.normpath((cwd or str(PROJECT_ROOT)).replace("\\", "/"))
    for words, pipeline in segments:
        lowered = [w.lower().strip("'\"") for w in words]
        if lowered[0] in CD_VERBS:
            here = _cd_target(words[1:], here)
            continue
        start = 1 if lowered[0] == "sudo" and len(lowered) > 1 else 0
        if lowered[start] not in verbs:
            continue
        named = [words[start + 1:]]
        if powershell:
            named += [s[1:] for s, p in segments
                      if s is not words and p == pipeline and s[0].lower() in PS_LIST_ALIASES]
        for args in named:
            for arg in args:
                for word in arg.split(","):
                    found = _names_protected(word)
                    plain = word.strip("'\"").replace("\\", "/")
                    if not found and here and plain and not _absolute(plain) \
                            and not _ps_dash(plain).startswith("-"):
                        found = _names_protected(posixpath.normpath(here + "/" + plain))
                    if found:
                        return found
    return ""


# P2-234 (J04j): pwsh 7.6.8 splits words on any Unicode separator (categories
# Zs, Zl, Zp, the char.IsSeparator of PowerShell CharTraits.cs) and on U+000B,
# U+000C, U+0085 (real probes). The categories come from unicodedata; the three
# other characters are not separators there, hence the short list.
SPACE_CATEGORIES = ("Zs", "Zl", "Zp")
OTHER_SPACES = "\x0b\x0c\x85"


def _plain_spaces(command: str) -> str:
    """The command with every Unicode space written as " ", before analysis."""
    return "".join(" " if ch in OTHER_SPACES or unicodedata.category(ch) in SPACE_CATEGORIES
                   else ch for ch in command)


def check_command(command: str, tool: str = "Bash", cwd: str = "") -> dict:
    """Check a command against guardrails. Returns {allow: bool, reason: str}."""
    command = _plain_spaces(command)
    cmd_lower = command.lower().strip()

    if is_recursive_force_rm(command, powershell=tool == "PowerShell"):
        return {
            "allow": False,
            "reason": "BLOCKED: `rm` with a recursive flag (with or without force) on any target. "
                     "This is blocked by guardrail rules. If you need to do this, "
                     "ask the user for explicit confirmation first."
        }

    found = mass_deletion(command, powershell=tool == "PowerShell")
    if found:
        return {
            "allow": False,
            "reason": f"BLOCKED: {found}. "
                     "This is blocked by guardrail rules. If you need to do this, "
                     "ask the user for explicit confirmation first."
        }

    if SECRET_FILE_RE.search(command.replace("`", "")):
        return {
            "allow": False,
            "reason": "BLOCKED: this command names a secret file (.env, credentials.json, "
                     "token.json). Secrets never go through the agent's shell: the scripts "
                     "read .env themselves. If the user really wants this, they run it "
                     "themselves."
        }

    # Check blocked patterns
    for pattern in BLOCKED_PATTERNS:
        if pattern.lower() in cmd_lower:
            return {
                "allow": False,
                "reason": f"BLOCKED: Command contains dangerous pattern '{pattern}'. "
                         f"This is blocked by guardrail rules. If you need to do this, "
                         f"ask the user for explicit confirmation first."
            }

    # Block pgrep -f polling loops (self-deadlock, see bash-wait-patterns.md)
    if PGREP_WAIT_LOOP_RE.search(command):
        return {
            "allow": False,
            "reason": (
                "BLOCKED: `until ! pgrep -f ...` / `while pgrep -f ...` "
                "self-deadlocks because the polling shell's own argv contains "
                "the pattern, so pgrep always matches the parent shell and the "
                "loop never exits. Use one of these instead: "
                "(a) the Bash tool's run_in_background=true parameter (preferred); "
                "(b) `pid=$!; wait \"$pid\"` inside a single Bash call; "
                "(c) the Monitor tool if you need streamed stdout. "
                "See .claude/rules/bash-wait-patterns.md."
            ),
        }

    # Check protected files for deletion
    for protected in PROTECTED_FILES:
        if protected in command and ("rm " in cmd_lower or "delete" in cmd_lower):
            return {
                "allow": False,
                "reason": f"BLOCKED: Cannot delete protected file '{protected}'. "
                         f"This file is critical to the system."
            }
    plain = command.replace("`", "")  # J04l: the PowerShell escape M`EMORY.md
    if DELETE_VERB_RE.search(plain) and CORE_NAME_RE.search(plain):
        return {"allow": False, "reason": "BLOCKED: Cannot delete MEMORY.md, 00-DOCTRINE.md "
                "or a _MOC-*.md (by name, in any folder). This file is critical to the system."}
    protected = protected_target(command, powershell=tool == "PowerShell", cwd=cwd)
    if protected:
        return {
            "allow": False,
            "reason": f"BLOCKED: Cannot delete protected file '{protected}' "
                     f"(a path or a wildcard names it). This file is critical to the system."
        }

    # Allow the command
    return {"allow": True, "reason": ""}


def log_block(command: str, reason: str) -> None:
    """Record a blocked command without storing its potentially sensitive text.

    Logging is best-effort: a journal failure must never change the guardrail
    decision or turn a blocked command into an allowed command.
    """
    if runs is None or outcome is None:
        return
    try:
        runs.record(
            "hook/guardrail_check",
            outcome.SUCCESS,
            "command blocked by guardrail",
            {"reason": reason[:160]},
        )
    except Exception:
        pass


def main():
    """Read hook input from stdin, check the command, exit appropriately."""
    try:
        hook_input = sys.stdin.read()
        if not hook_input:
            sys.exit(0)  # No input = allow

        data = json.loads(hook_input)
        tool_input = data.get("tool_input", {})

        # Extract the command being run
        command = tool_input.get("command", "")
        if not command:
            sys.exit(0)  # No command = allow

        try:
            result = check_command(command, str(data.get("tool_name", "Bash")),
                                   str(data.get("cwd") or ""))
        except Exception:
            # Fail closed on what looks destructive, open on the rest: a hook
            # bug must neither freeze the session nor let a deletion through.
            if DESTRUCTIVE_HINT_RE.search(str(command)):
                result = {"allow": False,
                          "reason": "BLOCKED: the guardrail could not analyze this "
                                    "command and it looks destructive. Ask the user "
                                    "for explicit confirmation first."}
            else:
                result = {"allow": True, "reason": ""}

        if not result["allow"]:
            log_block(command, result["reason"])
            # Exit code 2 = block the tool use
            # Print the reason so Claude sees it
            # Exit 2: Claude Code shows stderr, never stdout, to the agent.
            print(result["reason"], file=sys.stderr)
            sys.exit(2)

        # Exit code 0 = allow
        sys.exit(0)

    except json.JSONDecodeError:
        sys.exit(0)  # Can't parse = allow (don't break things)
    except Exception:
        sys.exit(0)  # Any error = allow (hooks shouldn't block on errors)


if __name__ == "__main__":
    main()
