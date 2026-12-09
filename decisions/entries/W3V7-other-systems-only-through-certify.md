# W3V7 — Other systems only through certify, with its skill and its check

**Status:** absorbed into [AGENTS.md#other-systems-only-through-certify](../../AGENTS.md#other-systems-only-through-certify),
[AGENTS.md#5-decision-log](../../AGENTS.md#5-decision-log),
[.claude/skills/verify-on-other-systems/SKILL.md#steps](../../.claude/skills/verify-on-other-systems/SKILL.md#steps),
[tools/check_other_systems.py](../../tools/check_other_systems.py),
[tools/tests/test_other_systems.py](../../tools/tests/test_other_systems.py), 2026-12-08 (owner, Q156; PR: pending).
It was accepted on 2026-12-02 (owner: yes to "freemocap takes the rule 'other systems only through certify' with its skill and its check tool, as in skellycam and skellytracker").

## Decision

1. **Rule.** You can test only on the system that you work on. You can reach each other system only
   through the self-test of the project, `freemocap.certify(level)`, and its report. An agent does
   not write a script or a manual step for a person to run on another system. A CI runner with no
   device can still run the checks that need no device. The text is in
   [`AGENTS.md`](../../AGENTS.md#other-systems-only-through-certify).
2. **Skill.** [`verify-on-other-systems`](../../.claude/skills/verify-on-other-systems/SKILL.md).
3. **Check.** [`tools/check_other_systems.py`](../../tools/check_other_systems.py) with its test
   [`tools/tests/test_other_systems.py`](../../tools/tests/test_other_systems.py). The pre-commit hook
   `other-systems` runs it on the files that a commit adds. `uv run pytest tools/tests` and the CI
   job "Doc checks" run it on each tracked file.
4. **Copy.** The files are copies of the files of skellycam. They do not import a file from another
   repository (section 5 of `AGENTS.md`). Only these values differ:
   - `EXEMPT_PATHS` is `freemocap/`, `freemocap-ui/`, `freemocap-docs/`, `packages/` and `.github/`.
   - The values are constants in the tool. freemocap has no `kit.toml` and no `kit_config.py`.
   - `CERTIFY_SPEC` is `freemocap/certification.py`. Its docstring holds the check names in code
     spans. freemocap has no separate certify spec.
   - `FIRST_PARTS` holds the check names of freemocap and `posthoc`. A name has no `:` part unless it
     is `posthoc:<label>`, so `CHECK_NAME` accepts a name with no `:` part.
   - `SELF_TEST` is `freemocap.certify`.

## Reason

- The rule exists in skellycam (skellycam ADR-VV4Q, skellycam ADR-K3BX, skellycam ADR-C307 and skellycam ADR-K9B7)
  and in skellytracker
  (skellytracker ADR-Q1NY, for its exempt paths). The owner wants one rule in each repository.
- A check on another system is part of a certify run in a freemocap build
  ([ADR-4TK3](4TK3-certification-work-division-run-order-and-platforms.md)).

## Consequences

- The names of some checks (`build-identity`, `spawn-child`, `bundle-imports`, `install-facts`) are
  not yet in a code span of `freemocap/certification.py`. A script cannot name them in
  `certify-check` until a code span holds them.
- A change of the rule in skellycam needs a change here (section 5 of `AGENTS.md`).

## Evidence

- On 2026-12-02: `uv run python tools/check_other_systems.py --all` gave no finding.
