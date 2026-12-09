# SC5K — Keep rule for an entry of `references.bib` that no file cites

**Status:** superseded by [F877](F877-repair-the-skill-kit-or-local-and-send-an-owned-subject-as-a-request.md),
2026-12-09 (owner; PR: pending). It was absorbed into
[CITATIONS.md#an-entry-with-no-citation](../../CITATIONS.md#an-entry-with-no-citation),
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
   For a refused or never-built option, a research note in `research/` cites it, and the entry is in
   `research/references.bib`. The note states the
   option, the status ("refused" or "not built") and the reason with its entry ID or commit. If the reason
   was never written down, the note says "Reason: not recorded" and gives the commit that added the source.
3. Delete each other entry. The commit body names each deleted key and its reason.
4. This rule replaces the sentence of `CITATIONS.md` "Retain useful background sources with an honest
   claim/review record rather than deleting unused entries." and the sentence of `AGENTS.md` "Preserve useful
   background references even when they have no current inline citation."

## Reason

- The owner decided it.
- The old sentence kept each entry. On 2026-12-09, 18 of the 98 entries had no citation. Some named a PR or
  a source tree of a FreeMoCap repository, one was a copy of an entry of skellytracker, and one had a claim
  that is false since the Rust capture backend of skellycam was removed.

## Consequences

- The first application, in the same change: citations are back for six entries, a research note cites two
  entries, nine entries are deleted and the claim of `pylsl1186InstalledWheel` is narrower.
  The owner then decided the last two: `mediapipePythonDelegateSelection` is deleted (another repository owns
  the subject and holds an equal entry), and `betterBibtexExport` is deleted (no file cites it after
  `CITATIONS.md` took the kit text).
- The kit "sources" block is taken ([ADR-2QMW](2QMW-take-the-kit-citation-rules-and-the-research-module.md)). So
  an entry that only a research note cites is in `research/references.bib`. The rule is kit text that `propose`
  wrote into the kit, and it waits for the kit.

## Alternatives rejected

- **Keep each entry with an honest claim (the old sentence).** An entry with no citation and no owner
  subject gives no paper trail, and its claim can become false with no check.
