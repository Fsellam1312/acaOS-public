"""Shared contract for the execution results of an automation.

The problem reproduced on 2026-09-12: a collection in total failure (no
source available) returned status=success and exit code 0, the failure living
only in errors[]. This module fixes four outcomes, and they alone, so that
every script and every consumer (automations.py, healthcheck.py, the Windows
Scheduler) reads them the same way:

  SUCCESS         every configured source answered (0 new results is a
                  success: an absence of news is not an absence of collection)
  PARTIAL         at least one configured source answered, at least one failed
  FAILURE         no configured source answered, although at least one attempt
                  was made
  NOT_APPLICABLE  no source is configured, or no attempt was made (missing
                  keys, a filter that selected nothing...)

A distinct exit code per outcome lets the Windows Scheduler and the calling
scripts react without reopening the JSON.
"""

SUCCESS = "success"
PARTIAL = "partial"
FAILURE = "failure"
NOT_APPLICABLE = "not_run"

ISSUES = (SUCCESS, PARTIAL, FAILURE, NOT_APPLICABLE)

EXIT_CODES = {SUCCESS: 0, PARTIAL: 1, FAILURE: 2, NOT_APPLICABLE: 3}

# Off-contract aliases, written by older scripts before this fix: read as a
# failure so the history of data/runs.json does not break.
FAILURE_ALIASES = {"echec", "error"}


def exit_code(status):
    return EXIT_CODES.get(status, EXIT_CODES[FAILURE])


def normalize(status):
    """Bring an off-contract (historical) status back to one of the four outcomes."""
    if status in ISSUES:
        return status
    if status in FAILURE_ALIASES:
        return FAILURE
    return FAILURE


def classify_sources(sources):
    """Deduces the overall outcome of a collection from the per-source results.

    `sources`: dict name -> {"configured": bool, "attempts": int, "ok": int}.
    A source not configured (missing key, no credentials) is ignored by the
    computation: it was never attempted, it is not a failure.

    Returns (outcome, summary_text).
    """
    configured = {n: s for n, s in sources.items() if s.get("configured", True)}
    if not configured:
        return NOT_APPLICABLE, "no source configured"

    attempted = {n: s for n, s in configured.items() if s.get("attempts", 0) > 0}
    if not attempted:
        return NOT_APPLICABLE, "no request launched"

    succeeded = [n for n, s in attempted.items() if s.get("ok", 0) > 0]
    failed = [n for n in attempted if n not in succeeded]

    if len(succeeded) == len(attempted) and len(succeeded) == len(configured):
        return SUCCESS, "all sources answered"
    if succeeded:
        return PARTIAL, "failing source(s): {}".format(", ".join(sorted(failed)))
    return FAILURE, "every configured source failed"
