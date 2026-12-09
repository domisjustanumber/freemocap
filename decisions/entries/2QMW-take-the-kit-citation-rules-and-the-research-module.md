# 2QMW — Take the kit citation rules and the research module; propose four citation changes to the kit

**Status:** absorbed into [CITATIONS.md#entry](../../CITATIONS.md#entry),
[CITATIONS.md#an-entry-with-no-citation](../../CITATIONS.md#an-entry-with-no-citation),
[CITATIONS.md#check](../../CITATIONS.md#check), [AGENTS.md#5-decision-log](../../AGENTS.md#5-decision-log),
[research/AGENTS.md#research-notes](../../research/AGENTS.md#research-notes),
[tools/tests/test_references_repo.py](../../tools/tests/test_references_repo.py), 2026-12-09 (the owner asked for the
clean-up of the decision logs; PR: pending). It was accepted on 2026-12-09 (owner).

## Decision

1. **Units taken.** This repository takes the kit units `CITATIONS.md` and `AGENTS.md#sources` at kit commit
   087eb97. They leave `[sync] skip` of `kit.toml`. The local `CITATIONS.md` and the local paragraph "External
   sources and citations" of `AGENTS.md` go. The Zotero and Better BibTeX text goes with them.
2. **Research module.** `research/` is a module with the log `research/decisions/`, from the research template and
   the module template of the kit. Its folder is in `module_logs`. The block
   [`sources`](../../AGENTS.md#5-decision-log) is the approval of this module log.
3. **Two bibliography files.** An entry that only a file under `research/` cites is in `research/references.bib`.
   The walk of `tools/check_references.py` skips `research` (`skipped_folders` of `[check_references]`), because
   the tool reads only the root file. `tools/tests/test_references_repo.py` checks `research/` against both files.
4. **One kit request with four parts.** `propose` wrote these local changes into the kit. They wait in
   `[kit.pending]`, and the request line is in the `## Requests` list of the kit open work:
   - a. One line in `CITATIONS.md`: the file is biblatex, and an entry uses a type of the biblatex manual that
     `tools/check_references.py` accepts. This part is **staged**. The kit is asked to make the check accept the
     biblatex types. Until the kit answers, the check of this repository keeps its types.
   - b. The section [An entry with no citation](../../CITATIONS.md#an-entry-with-no-citation)
     ([ADR-SC5K](SC5K-keep-rule-for-uncited-bibliography-entries.md)).
   - c. One line in `CITATIONS.md`: an entry for a source in a repository points to a commit or a release, not to
     a branch that moves.
   - d. `tools/check_references.py` reads `.toml` files, with one test in `tools/test_references.py`.

## Reason

- The owner decided it on 2026-12-09.
- The kit holds the form of a citation for each repository. A local copy with the same subject drifts.
- The steps of the skill [`kit-or-local`](../../.claude/skills/kit-or-local/SKILL.md): a general rule goes to the
  kit as a request, and the local text is the proposed kit text.

## Evidence

- `pyproject.toml` holds the markers `[@uvDependencyOverrides]` and `[@astralUvDependencySources]`. Before part d,
  no check read a `.toml` file.
- `references.bib` has 16 GitHub URLs: 8 point at `main` or `master`, 1 at a repository root, 6 pin a full SHA and
  1 a tag. `research/references.bib` has 2, both with a tag.
- `tools/check_references.py`: 89 references before, 79 after; 0 errors.

## Consequences

- A newer kit text of `CITATIONS.md`, `tools/check_references.py` or `tools/test_references.py` makes `pull`
  refuse until the kit takes or refuses the request.
- The 9 entries with a URL that moves do not change now.

## Alternatives rejected

- **Keep `CITATIONS.md` local with the rule of SC5K.** The rule is general. The skill sends a general rule to the
  kit.
- **Accept `@online` in the local check now.** An entry of that type fails after the next `pull`, until the kit
  check accepts it.

## Open work

See [open-work.md](../open-work.md).
