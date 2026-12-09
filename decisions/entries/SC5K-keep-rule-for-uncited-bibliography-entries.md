# SC5K — Keep rule for an entry of `references.bib` that no file cites

**Status:** absorbed into
[CITATIONS.md#references-and-intellectual-provenance](../../CITATIONS.md#references-and-intellectual-provenance),
2026-12-09 (owner; PR: pending). It was accepted on 2026-12-09 (owner).

## Decision

1. Keep an entry of `references.bib` that no file cites only when all three are true:
   - It is an external document, for example a paper, a vendor or docs page, a README or a model card. A PR,
     a commit or a source tree of a FreeMoCap repository is not a source. Its record is the PR page or the
     git history.
   - This repository owns the subject. If not, the entry moves to the research bibliography of the owner.
     If the owner has an equal entry, the entry is deleted.
   - The subject still exists. For a built thing, the code that it supports is at HEAD. For a refused or
     never-built option, a contributor can propose it again.
2. A kept entry must have a citation. For a built thing, the citation is beside the statement in that file.
   For a refused or never-built option, a research note in `research/` cites it. The note states the
   option, the status ("refused" or "not built") and the reason with its entry ID or commit. If the reason
   was never written down, the note says "Reason: not recorded" and gives the commit that added the source.
3. Delete each other entry. The commit body names each deleted key and its reason.
4. This rule replaces the sentence of `CITATIONS.md` "Retain useful background sources with an honest
   claim/review record rather than deleting unused entries."

## Reason

- The owner decided it.
- The old sentence kept each entry. On 2026-12-09, 18 of the 98 entries had no citation. Some named a PR or
  a source tree of a FreeMoCap repository, one was a copy of an entry of skellytracker, and one had a claim
  that is false since the Rust capture backend of skellycam was removed.

## Consequences

- The first application, in the same change: citations are back for six entries, a research note cites two
  entries, nine entries are deleted and the claim of `pylsl1186InstalledWheel` is narrower.
  `mediapipePythonDelegateSelection` and `betterBibtexExport` wait for the owner.
- The kit "sources" block is not taken. So each kept entry stays in the root `references.bib`, also for a
  research note.

## Alternatives rejected

- **Keep each entry with an honest claim (the old sentence).** An entry with no citation and no owner
  subject gives no paper trail, and its claim can become false with no check.
