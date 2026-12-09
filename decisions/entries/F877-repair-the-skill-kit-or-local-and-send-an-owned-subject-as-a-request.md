# F877 — Repair the skill `kit-or-local` after its first use; send a text of a subject of another owner as a request

**Status:** absorbed into
[CITATIONS.md#an-entry-with-no-citation](../../CITATIONS.md#an-entry-with-no-citation),
[.claude/skills/kit-or-local/SKILL.md#two-places-only](../../.claude/skills/kit-or-local/SKILL.md#two-places-only),
[.claude/skills/kit-or-local/SKILL.md#steps](../../.claude/skills/kit-or-local/SKILL.md#steps),
2026-12-09 (absorb at landing; PR: pending). It was accepted on 2026-12-09 (owner). It supersedes
[SC5K](SC5K-keep-rule-for-uncited-bibliography-entries.md).

## Decision

1. **A subject of another owner.** When a text here belongs to a subject that another repository owns, do not look
   into that repository to see if it already has the text. Send the text to the owner as a request. Delete it here
   when the owner has answered. This is in [Two places only](../../.claude/skills/kit-or-local/SKILL.md#two-places-only).
2. **The citation rule.** Condition 2 of
   [An entry with no citation](../../CITATIONS.md#an-entry-with-no-citation) changes to: "This repository owns the
   subject. If another repository owns it, send the entry to the owner as a request. Delete it here when the owner
   has answered, not before." The other rules of SC5K stay, and that heading states them. The sentences that SC5K
   replaced stay removed. `propose` wrote the changed text into the kit as part b of the request of
   [ADR-2QMW](2QMW-take-the-kit-citation-rules-and-the-research-module.md).
3. **The skill repair.** The [Steps](../../.claude/skills/kit-or-local/SKILL.md#steps) of the skill tell how to find
   the kit branch from the commit of `[kit]`, how to take a unit that is in `skip`, where a stage is written, which
   parts one entry can cover, that `propose` freezes the text and how to change a pending unit, the check of the
   kit checkout before a write, and the short request line for a long text.

## Reason

- The owner approved the repair on 2026-12-09, after the first use of the skill for the request of ADR-2QMW.
- That use found these faults. Step 1 said "the remote head", but the kit is on a branch that is not the default
  branch. The skill did not say that `propose` freezes the text, how to take the unit `AGENTS.md#sources` that
  was in `skip` and needed a module, where a stage is written, that one entry can cover the four parts, or what to
  do when the kit checkout holds changes. It asked for the proposed text in the request line, also for a long text.
- Condition 2 of SC5K told an agent to look for an equal entry in another repository. The skill and
  [AGENTS.md](../../AGENTS.md#4-project-rules) tell an agent not to read another repository. The owner decided:
  "This repository owns the subject. If another repository owns it, send the entry to the owner as a request.
  Delete it here when the owner has answered."

## Alternatives rejected

- **Two entries, one for the skill and one for the citation rule.** Item 1 and item 2 are one decision of the owner,
  and the repair is one approval.
