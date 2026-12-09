# S7CX — Tree rule version 2: an untracked `.gitignore` counts; `dist/.gitignore` is allowed

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule](../../current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-07 (owner decision in the skellycam
session; kit commit f143f41, skellycam ADR-1W8K). It adds to item 4 of
[NAN5](NAN5-build-identity-by-the-shared-tree-rule.md). The other rules of NAN5 stay.

## Decision

1. The kit units `certify-tree-rule.toml` (block `certify-tree-rule`) and `certify-tree-rule-cases.toml` are a byte
   copy of kit commit f143f41: `[shared]` version 2 and the cases file version 2.
2. Call 4 of `freemocap/system/certify/source_tree.py` also lists each ignored untracked `.gitignore` of the tree
   with the pathspec `:(top,glob,icase)**/.gitignore` (`IGNORE_FILES`).
3. `judge` checks an ignored path that is named `.gitignore` (case ignored) against `allowed`, not against
   `ignored_in_code`. Thus an untracked `.gitignore` outside the allowed folders makes the tree modified, also
   outside a code root and also when git ignores it.
4. The `[repo]` table does not change. Its `version` stays 1. A report gives `tree_rule` `2.1`.

## Reason

- A `.gitignore` changes what git lists. An own `.gitignore` can thus hide a code file from the rule.
- The tools of a clean install write their own `.gitignore` only in allowed folders: `.venv/`, `.pytest_cache/`,
  `.ruff_cache/`, `node_modules/` and `dist/` of `uv build`.

## Evidence

- On 2026-12-07, a local clone of cac7ae2c with this change judged `false`, `2.1` in 0.23 s.
- The installed README test clone at 9b908148 (with `.venv`, `node_modules` and one server run), judged by this
  rule, gave `false`, `2.1` in 1.3 s to 1.6 s. Call 4 listed `.venv/.gitignore` and the `.gitignore` of a
  package in `node_modules`.
- Tests: `freemocap/tests/test_certify_source_tree.py` (all 60 shared cases and the `.gitignore` git tests).

## Not repeated

- The new pathspec makes call 4 walk `.venv` and `node_modules`. Without `core.longpaths`, git warns
  "Filename too long" for deep folders there and still exits 0.
