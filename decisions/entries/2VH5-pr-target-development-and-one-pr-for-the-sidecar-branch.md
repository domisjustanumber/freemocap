# 2VH5 — The PR target is `development`; the sidecar branch is one PR

**Status:** absorbed into [AGENTS.md#6-git-rules](../../AGENTS.md#6-git-rules), 2026-12-08 (owner, Q156; PR: pending).
It was accepted on 2026-12-03 (owner: "this is going to be one big PR into upstream development. This branch must
be renamed to dom/sidecars-pipelines-jpegs", then yes to the change of the two lines of `AGENTS.md`).

## Decision

1. Each PR opens against the branch `development` of `freemocap/freemocap`.
2. The rule "one kind of change in each new PR" stays. The one exception is the branch
   `dom/sidecars-pipelines-jpegs`: it is one PR with code, docs and CI.
3. The branch `sidecar-implementation` has the new name `dom/sidecars-pipelines-jpegs`. The old name is deleted on
   the fork of the owner.
4. The workflow `.github/workflows/secrets.yml` runs on `development`, not on `sfn26`.

## Reason

- The owner decided it.
- The upstream repository merged `sfn26` into `development` on 2026-12-01 (its PR 941). It has no branch `sfn26`
  now.
- The work of the branch is one change for a reviewer: the parts do not run alone.

## Consequences

- The PR is large. On 2026-12-03 the branch was 779 commits ahead of `development` and 9 commits behind it
  (`git rev-list --left-right --count`, git 2). The 9 commits include the merge of `sfn26` and three commits that
  remove files. The branch must merge `development` before the PR opens.

## Alternatives rejected

- **A split into code, docs and CI PRs.** The owner chose one PR.
