# Knowledge freshness

User rule from 2026-09-19. Same logic as the `artiste-voleur` skill,
applied to knowledge rather than to skills.

**Trigger:** a project touches a domain where the user's knowledge should be
refreshed for the work to be done properly. That is the case when
`acaBrain/<space>/knowledge/` has no page on the subject, when its page is
outdated, or when the subject moves fast (AI tools, platforms, algorithms,
regulation, job-market practices). Start nothing: first propose, in one short
question, whether to update the user's knowledge on this subject or continue
with what the vault holds today.

Do not trigger for a subject the vault already covers up to date, nor for a
one-off question with no future.

**If yes:**

1. Up-to-date research via the `research` skill, recent sources, several
   languages when useful.
2. Write or update the pages of `acaBrain/<space>/knowledge/` according to
   `acaBrain/00-DOCTRINE.md`: 1 page = 1 concept, indexed by `_MOC-Knowledge`,
   named after the concept.
3. Every external fact carries **its source and the date it was recorded**.
   The user's own journey is never sourced: their word is the authority
   (2026-09-19).
4. Summarize in a few lines what changed, then resume the project.

**If no:** continue with the vault as it is, without asking the question again
for the same project.
