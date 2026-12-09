# J18H — The full agents and ADR kit with `tools/kit_sync.py` and `kit.toml`

**Status:** absorbed into [AGENTS.md#1-purpose](../../AGENTS.md#1-purpose),
[AGENTS.md#2-skills](../../AGENTS.md#2-skills), [AGENTS.md#4-project-rules](../../AGENTS.md#4-project-rules),
[AGENTS.md#5-decision-log](../../AGENTS.md#5-decision-log), [AGENTS.md#6-git-rules](../../AGENTS.md#6-git-rules),
[AGENTS.md#8-private-data](../../AGENTS.md#8-private-data), [decisions/README.md#rules](../README.md#rules),
[.claude/skills/change-decision-log/SKILL.md#rules](../../.claude/skills/change-decision-log/SKILL.md#rules),
[tools/kit_sync.py](../../tools/kit_sync.py), [tools/check_line_ends.py](../../tools/check_line_ends.py),
[tools/check_decision_log.py](../../tools/check_decision_log.py), [tools/check_links.py](../../tools/check_links.py),
[tools/tests/test_repo_values.py](../../tools/tests/test_repo_values.py), 2026-12-08 (owner, Q156; PR: pending).
It was accepted on 2026-12-07 (owner, relayed by the coordinator; commit to dom/sidecars-pipelines-jpegs).

## Decision

This entry supersedes [ADR-0001](0001-decision-log-agents-md-and-private-data.md) in full. It mirrors skellycam
ADR-X1T8 and skellytracker ADR-Q1NY.

1. **Two-way sync.** This repository takes the agents and ADR kit of freemocap/project, kit commit f143f41, with
   `tools/kit_sync.py` (`check`, `pull`, `propose`) and a repo-owned [`kit.toml`](../../kit.toml). The hand copies of
   the tools, the tests, the skills and the rule text are replaced by the kit units.
   [Section 4](../../AGENTS.md#4-project-rules) states the kit-text and line-end rules.
2. **Units taken.** Each unit of the kit manifest, except the units in `[sync] skip`.
3. **Units skipped.** `.github/workflows/doc-checks.yml`, `CITATIONS.md` and the block `AGENTS.md#sources` wait for
   a decision of the owner. The files of this repository for them stay as they are. Thus there is no `research/`
   module log yet, and the paragraph "External sources and citations" of `AGENTS.md` stays.
   `tools/check_other_systems.py` and `tools/tests/test_other_systems.py` also wait for the owner: the kit copy holds
   the check names of skellycam, and this repository keeps its copy of
   [ADR-W3V7](W3V7-other-systems-only-through-certify.md). The kept test checks that the hook runs
   `uv run --no-project`, so the block `.pre-commit-config.yaml#other-systems-hook` is also skipped and the hook of
   this repository stays.
4. **Values.** `[values]` of `kit.toml` holds the values of the placeholders. The tables of the check tools hold the
   module logs `freemocap/decisions` and `freemocap-ui/decisions`, the target branch, the allowed address, the link
   folders, the citation walk and the golden paths. The limits are the kit defaults.
5. **Target branch.** The target branch of the log is `development`
   ([ADR-2VH5](2VH5-pr-target-development-and-one-pr-for-the-sidecar-branch.md)), not `sfn26`.
6. **Line ends.** Each text file uses LF line ends on each system. The kit block of `.gitattributes` sets it, and
   `tools/check_line_ends.py` checks the index.
7. **Layout of a log.** Each of the three logs has an `evidence.md` with the Evidence table. The change rules of a
   log are in the skill `change-decision-log`. The `[repo]` table of the tree rule is not part of this entry.
8. **Kept rules of 0001.** These headings and tools state them:
   - the log, its files, module logs, one ID space, tools and scripts:
     [Section 5](../../AGENTS.md#5-decision-log) and the [Rules](../README.md#rules);
   - the instruction files, `CLAUDE.md` and the skills: [Section 1](../../AGENTS.md#1-purpose) and
     [Section 2](../../AGENTS.md#2-skills);
   - `plans/`: [Section 6](../../AGENTS.md#6-git-rules);
   - the allowed edits, absorption, supersession, the status changes, `done` and consolidation:
     [Rules](../../.claude/skills/change-decision-log/SKILL.md#rules) of the skill;
   - private data, `.private-terms`, camera media and gitleaks: [Section 8](../../AGENTS.md#8-private-data);
   - the tables, the status forms, the limits, the links and the full-SHA permalinks: the docstrings of
     [`tools/check_decision_log.py`](../../tools/check_decision_log.py) and
     [`tools/check_links.py`](../../tools/check_links.py).

   No heading states this rule of 0001, so it stays here as text: do not put instructions in a `CLAUDE.md`. Each
   `CLAUDE.md` holds only `@AGENTS.md`.

## Reason

- The owner: each repository that uses the kit takes the full kit, and gives its own changes back
  (freemocap/project ADR-B1QZ).
- One `kit.toml` keeps each kit tool the same file in each repository.
- LF line ends keep the hash checks of files the same on each system (skellycam ADR-Y80S, item 6).

## Consequences

- The kit hooks run `uv run python`, not `uv run --no-project python`. The project environment needs the sibling
  checkouts of `[tool.uv.sources]`, as [Section 3](../../AGENTS.md#3-install-and-test) states.
- The kit private-data tool skips `package-lock.json`, but not `npm-shrinkwrap.json` or `pnpm-lock.yaml`. This
  repository tracks neither.
- The kit skill `verify-on-other-systems` gives a skellycam check name as its example.
- After the commit, each worktree that git wrote with CRLF needs `tools/check_line_ends.py --refresh` once.

## Open work

See [open-work.md](../open-work.md).
