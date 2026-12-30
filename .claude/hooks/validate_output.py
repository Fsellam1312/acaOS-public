#!/usr/bin/env python3
"""PostToolUse hook: reports a script that failed, without ever blocking.

Fixed on 2026-09-12. Two defects confirmed by the audit:

1. The hook read `tool_output`, a field that does not exist in the documented
   Claude Code hooks contract. The real field is `tool_response`, and for the
   Bash tool it carries a content object (`{"type": "text", "text": "..."}`
   per the official doc; some versions give `{"stdout": ..., "stderr": ...}`
   directly). Both shapes are read here.
   Reference: https://code.claude.com/docs/en/hooks#posttooluse
2. Failure detection only looked for `success == false`, missing scripts that
   report `{"status": "error"}` or any other convention.

Accepted limitation: PostToolUse observes an operation already executed. It
can neither cancel it nor prevent its effect; it can only inform Claude before
the next turn. To block an action before it happens, use PreToolUse
(guardrail_check.py), not this hook.

Output: always exit 0 (never blocking). The feedback to Claude goes through
the documented `hookSpecificOutput.additionalContext` field, the only
mechanism that actually surfaces information on exit 0 (a plain print is not
enough: ordinary text on stdout only lands in the debug log).
"""

import json
import sys

# From the contract of lib/acaos/outcome.py (batch A). A fixed script only
# writes these four values, but older writings ("echec", "error") and the old
# {"success": false} convention must remain recognized.
FAILURE_ISSUES = {"failure", "echec", "error"}
PARTIAL_ISSUES = {"partial"}
VALID_ISSUES = {"success", "partial", "failure", "not_run", "echec", "error"}


def extract_text(tool_response):
    """Bring back the textual content of tool_response, whatever its shape.

    The documented contract gives {"type": "text", "text": "..."} for textual
    content. A variant observed on some versions gives {"stdout": ...,
    "stderr": ...} directly for the Bash tool. A missing field or one of an
    unexpected type (number, list, None) must never crash the hook: it simply
    produces an empty string, treated as "nothing to validate".
    """
    if tool_response is None:
        return ""
    if isinstance(tool_response, str):
        return tool_response
    if isinstance(tool_response, dict):
        for key in ("text", "stdout"):
            value = tool_response.get(key)
            if isinstance(value, str):
                return value
    return ""


def validate_json_output(text):
    """Check that a text claiming to be JSON is, and read its issue.

    Only applies to outputs that *promise* to be JSON (they start with { or
    [): an ordinary command returning free text stays usable without ever
    triggering a warning.
    """
    stripped = text.strip()
    if not stripped or stripped[0] not in "{[":
        return {"valid": True, "reason": "no announced JSON, nothing to validate"}

    try:
        data = json.loads(stripped)
    except (json.JSONDecodeError, ValueError) as exc:
        return {"valid": False,
                "reason": "announced JSON but invalid: {}".format(exc)}

    if not isinstance(data, dict):
        return {"valid": True, "reason": "valid JSON (list), no status to read"}

    status = data.get("status")
    if isinstance(status, str):
        if status in FAILURE_ISSUES:
            return {"valid": False,
                    "reason": "the script reports a failure (status={})".format(status)}
        if status in PARTIAL_ISSUES:
            return {"valid": True,
                    "reason": "partial result (status=partial): to verify",
                    "warning": True}
        if status not in VALID_ISSUES:
            return {"valid": True,
                    "reason": "status outside the contract ({}): neither success nor known failure".format(status),
                    "warning": True}
        return {"valid": True, "reason": "status={}".format(status)}

    # Inherited convention, outside the contract of lib/acaos/outcome.py: an
    # explicit `success` boolean rather than a `status` field.
    if data.get("success") is False:
        return {"valid": False,
                "reason": "the script reports success=false: {}".format(
                    str(data.get("error") or data.get("message") or "reason not specified"))[:200]}

    return {"valid": True, "reason": "valid JSON, no failure indicator"}


def hook_output(additional_context=None):
    """Emit the hook JSON response on stdout, the only channel Claude reads."""
    if additional_context:
        print(json.dumps({
            "hookSpecificOutput": {
                "hookEventName": "PostToolUse",
                "additionalContext": additional_context,
            }
        }, ensure_ascii=False))
    sys.exit(0)  # never blocking: PostToolUse cannot cancel the action


def main():
    try:
        raw = sys.stdin.read()
    except Exception:
        hook_output()
        return

    if not raw or not raw.strip():
        hook_output()
        return

    try:
        hook_input = json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        hook_output()
        return

    if not isinstance(hook_input, dict):
        hook_output()
        return

    tool_name = hook_input.get("tool_name")
    if tool_name not in ("Bash", "PowerShell"):
        hook_output()
        return

    text = extract_text(hook_input.get("tool_response"))
    result = validate_json_output(text)

    if not result["valid"]:
        hook_output("Output validation: {}".format(result["reason"]))
        return
    if result.get("warning"):
        hook_output("Output validation (warning): {}".format(result["reason"]))
        return
    hook_output()


if __name__ == "__main__":
    main()
