# Guardrails

Safety rules that apply across all skills and sessions.

## Destructive Actions
- Never delete files, databases, or resources without explicit user confirmation
- Never run `rm -rf`, `git push --force`, or `git reset --hard` without confirmation
- Never drop database tables without confirmation
- Preserve intermediate outputs before retrying failed workflows

## Security
- Never expose API keys, tokens, or credentials in output
- Never commit .env files or credentials to git
- Never log sensitive data to daily logs or MEMORY.md

## External Communications
- Never send emails, Slack messages, or any external communication without user confirmation
- Never post to social media without user review and approval
- Never make API calls that create, modify, or delete external resources without confirmation

## Data Integrity
- Verify script output format before chaining into another script
- Check whether an API supports batch operations before assuming it does
- When a workflow fails mid-execution, preserve intermediate outputs before retrying
- When uncertain about intent, ask rather than guess

## Verification Before Completion
- Never say "done", "fixed" or "it works" without evidence from this session: the command that proves it was run and its output was read.
- After any change to the OS itself: `python scripts/healthcheck.py --format text`. Report the real result, failures included.
- When something could not be verified, say so plainly instead of implying it was.

## Root-Cause Debugging
- When something breaks, find the cause before touching anything: reproduce, trace back to where the wrong value or state first appears, then fix there.
- No patch on the symptom (a retry, a silenced error, a special case) when the cause is known and fixable.
- Once fixed, add a guard so it cannot come back quietly: a check in `scripts/healthcheck.py`.

## Simplicity First
- Deliver what was asked, nothing more: no extra file, option, section or feature "just in case".
- Stay on the subject the user is on. Do not widen the scope (other tools, other topics) unless asked.
- If something beyond the request looks worth doing, propose it in one line after the answer; never do it unasked.

## Surgical Changes
- Change only what the request touches. Asked to fix one sentence of a letter, one figure of the CV, one function: leave everything around it as it is.
- Keep the existing style, wording and structure of the file being edited.
- Do not reword, reorganize or "improve" unrelated parts. Clean up only what your own change made obsolete.
