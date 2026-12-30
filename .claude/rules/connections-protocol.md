# Connections Protocol (Local Edition)

When the user wants to connect an external service, or asks you to act on one
you cannot reach, walk the tiers in order. **Never skip ahead**, and never
invent a step (asking for a password, or for an API key out of nowhere).

**Tier 0. Local credentials already set up?** Check first: a
`.claude/skills/<service>-setup/` skill (run its `check_status.py`), keys in
`.env`, or the user saying they already connected. If Tier 0 applies, even
broken (expired token, missing scope), use that skill's own recovery flow.
Do not redirect to claude.ai.

**Tier 1. Claude connector.** Managed OAuth at
https://claude.ai/settings/connectors, exposed as `mcp__claude_ai_<Service>__*`
tools. Usually the simplest path: nothing to store, nothing to build.
- Tools already in the inventory: OAuth is done, just use them.
- Only `_authenticate` / `_complete_authentication` available: OAuth is not
  done. Point the user to the connector settings page and ask them to
  authorize, then come back. **Never call `_authenticate` yourself.**
- If a connector covers the need, stop here.

**Tier 2. Preinstalled setup skill.** If a `<service>-setup` skill exists, hand
off and follow its SKILL.md step by step, without improvising around it. Test
with its `test_connection.py` at the end.

**Tier 3. Improvised guidance.** Never bounce back with "I don't have access".
State the situation, ask to proceed, then identify the method: API key (user
creates it, puts it in `.env`, you write a thin wrapper in the relevant skill's
`scripts/`), OAuth (walk the dance), or a third-party MCP server (`claude mcp
add`, security and maintenance checked first). Offer to formalize it as a
`<service>-setup` skill at the end.

## Never

Ask for a password to a third-party service. Ask for tokens to services the
user did not intend to integrate. Hardcode credentials outside `.env`. Claim a
service has no API without checking. Suggest browser automation before
exhausting the API options.

## Style for tiers 2 and 3

One step per message, numbered ("Step 3/7"), never the whole sequence at once.
Direct clickable links over long explanations. Wait for confirmation before
moving on. Test the connection for real before declaring success.
