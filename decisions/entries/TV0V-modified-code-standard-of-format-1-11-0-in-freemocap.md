# TV0V — The modified-code standard of format 1.11.0 in freemocap: `tree_check`, `tree_rule`, `dependencies` and `<label>:pair`

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule](../../current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule),
[current-work-plans/02-pipeline/certification.md#full-benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (owner approved parts 1 to 3 of the standard; coordinator
session).

## Decision

freemocap writes its part of the modified-code standard of the certify report format 1.11.0
(skellycertify [ADR-BDJ3](https://github.com/domisjustanumber/skellycertify/blob/2874c9c79b78eae623d16f302e68fd7195ec6745/decisions/entries/BDJ3-format-1-11-0-modified-code-standard.md)).
The aim: a report tells whether the certify checks ran against the code of `commit` or against code that was changed
on the system.

1. The module report and the report file declare `skellycertify.report/1.11.0`.
2. `package` has `tree_check`, `tree_rule` and `dependencies`. `tree_check` is `git` for a read of a checkout under the
   tree rule, `build-file` for a value that CI wrote, else `none`. `tree_rule` is the sha256 of the rule file of the
   commit, or `null` when it is not a valid rule. It replaces `details.tree_rule`, which held the rule version.
3. `dependencies` has one item for each sibling whose code the certify run loads: skellycam, skellyforge, skellylogs and
   skellytracker, and at level full also the Blender add-on. A sibling that is an editable checkout gets the git read
   of `freemocap/system/certify/source_tree.py` on its root. Another install gives no commit and `tree_check` `none`.
4. The reasons `tree-not-checked` and `dependency-modified` go in `evidence.reasons` as format 7.1 statement 3 says.
   `build-identity` is then `record-only` with the first reason.
5. A commit with no rule file gives `tree_modified` `null` with the word `no-rule`. A commit that holds a rule file
   and a tree that lost it give `true`. The read of the commit is `ls-tree` and `cat-file blob` inside the deadline of
   the read.
6. This repository has no generated version file in a code root. `[repo] ignored_in_code` does not change.
7. The roll-up check of a skellytracker pair is `<label>:pair` from format 1.11.0 and `<label>` before (skellycertify
   [ADR-J96E](https://github.com/domisjustanumber/skellycertify/blob/2874c9c79b78eae623d16f302e68fd7195ec6745/decisions/entries/J96E-one-form-for-the-list-of-check-names.md)).
   `freemocap/system/certify/quick_check.py` reads both names, for the progress row and for the result of the quick
   check of one pair.

## Reason

- skellycertify owns the format. ADR-BDJ3 requires each package to write the new fields and the schema id 1.11.0.
- Only a check at run time proves `false`. A value that only CI wrote does not show that the running code is the code
  of the commit.
- A changed sibling makes the result of freemocap as weak as a changed freemocap.
- A commit that never had a rule file does not prove a change. The old `true` for each missing rule file was wrong.
- The modules that the post-hoc session, the realtime session, the Blender export and the stand-in cameras import
  give the list of siblings (code fact, an import of these modules on 2026-12-09). skelly_synchronize and skellypings
  are not loaded. freemocap-stream is in `packages/`, a code root of this repository.

## Consequences

- Today each report of a source checkout has `dependency-modified`: skellyforge, skellylogs and the Blender add-on have
  no `certify-tree-rule.toml`, so their read gives `no-rule`.
- An installed or frozen build reports `tree_check` `none` or `build-file`, so it is a record only until it has a
  `record` or `manifest` check.
- The build-identity check makes up to five git reads. They run at the same time. On the development system the whole
  identity read took 2.6 s.

## Alternatives rejected

- Keep `details.tree_rule` with the rule version beside `package.tree_rule`. Two fields with one name and two meanings
  confuse a reader, and the sha256 identifies the exact rule.
- `tree_check` `git` for a commit with no rule file. The format defines `git` as a read with the tree rule.
- A list of siblings from the modules that the process holds at the end of the run. The checks run in spawn children,
  so the parent process does not hold each module that the run loads.

## Open work

[open-work.md](../open-work.md)
