# M8EC — The certification spec is a normative document, and the certification entries are absorbed into it

**Status:** absorbed into
[.claude/skills/change-decision-log/SKILL.md#rules](../../.claude/skills/change-decision-log/SKILL.md#rules),
[current-work-plans/02-pipeline/certification.md#certification](../../current-work-plans/02-pipeline/certification.md#certification),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-09 (owner).

## Decision

1. **Normative document.** [`current-work-plans/02-pipeline/certification.md`](../../current-work-plans/02-pipeline/certification.md)
   is a normative document. It states the certification rules of freemocap that are in force. `NORMATIVE_DOCS` of
   `kit.toml` lists it.
2. **Absorbed entries.** These accepted entries are absorbed into it after an entry-by-entry check: root 4TK3, FS1H,
   FG8V, WKE6, 6YY0, H059, FS03, 8BP8, 5XXN, 7RFY, WP3Z, NG3E, BMA1, D5NG, 5BZG, 7E3C, 4ZPY, NAN5, S7CX and BW3J;
   freemocap Z7EQ; freemocap-ui JDH9.
3. **Merged rules.** Where a later entry changes an earlier rule or makes an exception to it, the spec states the
   merged rule one time and cites each origin entry.
4. **Two entries stay accepted.** [ADR-YZC3](YZC3-start-check-required-run-and-lock.md) item 5 and
   [ADR-5ZRX](5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md) item 5 do not agree about the Electron menu
   during the lock, and neither entry says which rule wins. The spec states both rules and marks the conflict as not
   decided. The two entries stay `accepted` until the owner decides.

## Reason

- The read path was at 90% of its limit (198,499 of 220,000). The skill requires an absorb at that level.
- 24 entries stated the rules of one feature. Some later entries changed earlier rules. One document with the
  merged rules is easier to read and to apply than the entries together.
- An entry with a conflict that the owner has not decided cannot be absorbed: the spec would then decide it.

## Consequences

- A change of a certification rule changes the spec and cites its own entry next to the changed rule.
- The read-path limit stays 220,000.
- The [open work](../open-work.md#certification) names the spec as the place of the certification rules.

## Alternatives rejected

- **One spec for each package boundary.** The rules cross the boundaries, for example the run order and the
  hand-in. One document keeps each rule in one place.
- **Absorb into the [checkpoint](../../current-work-plans/02-pipeline/ep-certification-integration.md).** It holds
  history and build records, not only the rules in force.
