# BW3J — Tree rule `[repo]` version 2: `benchmarks/` and `current-work-plans/` are allowed

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule](../../current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-07 (owner, relayed by the coordinator).
It adds to item 4 of [NAN5](NAN5-build-identity-by-the-shared-tree-rule.md) and to item 4 of
[S7CX](S7CX-tree-rule-version-2-and-gitignore.md). The other rules of NAN5 and S7CX stay.

## Decision

1. The `[repo]` table of [`certify-tree-rule.toml`](../../certify-tree-rule.toml) adds `benchmarks/**` and
   `current-work-plans/**` to `allowed`.
2. Its `version` is 2. With `[shared]` version 2, a report gives `tree_rule` `2.2`.
3. `experiments/` does not change. It is not in `code_roots` and not in `allowed`, so a change of a tracked file in
   it makes the tree modified.
4. The kit block `certify-tree-rule` and `certify-tree-rule-cases.toml` do not change.

## Reason

- `benchmarks/` holds the benchmark records and summaries. `current-work-plans/` holds the plans, the data model and
  the protocol documents. No code of the build reads these folders. A change in them does not change what a tester
  runs, so it must not make the tree modified.
- This closes the open-work question about the classes of `benchmarks/` and `current-work-plans/`.

## Evidence

- Tests: `freemocap/tests/test_certify_source_tree.py` (`test_this_repositorys_table_classes` has paths in the two
  folders and in `experiments/`; the rule file test checks the versions 2 and 2) and
  `freemocap/tests/test_certify_report_file.py` (a checkout gives `2.2`).

## Open work

See [open-work.md](../open-work.md).
