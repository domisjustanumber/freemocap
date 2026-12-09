# 42TW — freemocap-ui takes the player of skellycam as a checked copy

**Status:** absorbed into [AGENTS.md#5-decision-log](../../AGENTS.md#5-decision-log),
[freemocap-ui/AGENTS.md#module-rules](../../freemocap-ui/AGENTS.md#module-rules),
[tools/player_copy.py](../../tools/player_copy.py),
[tools/tests/test_player_copy.py](../../tools/tests/test_player_copy.py), 2026-12-09 (owner approved the absorb;
PR: pending). Item 6 gave the scope of phase 1 only, and item 8 left the next phases to later entries. freemocap-ui
[ADR-PKC9](../../freemocap-ui/decisions/entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md) and
[ADR-BDY2](../../freemocap-ui/decisions/entries/BDY2-new-recordings-open-in-the-shared-player-in-electron.md) use
the copy now, so no rule of item 6 stays. It was accepted on 2026-12-08 (owner, relayed by the coordinator).

## Decision

1. The folder `freemocap-ui/src/player/` is a copy of the folder `skellycam-ui/src/player/` of the
   skellycam repository, at the same relative depth. It is not an npm package and not a workspace.
2. This copy is an exception to the rule "Do not import a file, a test or a tool from another
   repository" of [`AGENTS.md`](../../AGENTS.md#5-decision-log). FreeMoCap can import from the
   sub-skelly repositories. The exception is only for this folder.
3. Do not edit a file in the copy. A change goes to skellycam first. Then
   `uv run python tools/player_copy.py pull` takes it.
4. [`tools/player_copy.py`](../../tools/player_copy.py) keeps the copy equal. `pull [REF]` reads only
   committed content of `../skellycam` and writes the skellycam commit and the SHA-256 of the copied
   tree into [`freemocap-ui/player-copy.toml`](../../freemocap-ui/player-copy.toml). `check` fails
   when the copy does not have that hash. When `../skellycam` exists, `check` also fails when the
   copy is not equal to `skellycam-ui/src/player/` at the HEAD of that checkout. CRLF and LF are
   equal. When `../skellycam` is absent (the CI doc checks), `check` prints a note and skips that
   comparison. [`tools/tests/test_player_copy.py`](../../tools/tests/test_player_copy.py) runs the
   real `check`, so `uv run pytest tools/tests` enforces it.
5. In freemocap-ui, `npm run test:player` runs the unit tests of the copy with
   `--test-skip-pattern=T-TIM-24`. The two T-TIM-24 tests read Python files of the skellycam
   repository by a path from its root, so they can pass only in skellycam. skellycam runs them.
   `tsconfig.json` sets `allowImportingTsExtensions` and excludes `src/player/tests`.
   `tools/test-sdk-integration.mjs` and `tools/check-ui-styles.mjs` skip the copy.
6. Phase 1 is the copy and the check only. The app does not use the copy yet.
7. For now there are two players. The shared player of the copy is for the preview tile and the new
   recordings. The `<video>` player of freemocap-ui stays for the older recordings and the imported
   mp4 files. One player for all files is open work.
8. This entry does not decide the next phases in detail.

## Reason

- skellycam builds the player and the preview tile one time, and the FreeMoCap UI takes a copy of the
  folder (skellycam ADR-MX8V item 15; skellycam ADR-J2BQ item 6: a self-contained module that the
  freemocap UI can take). The copied commit `5ba3de7e2` of skellycam is not on the skellycam fork
  yet, so this entry gives no permalink.
- A copy with a strict check finds a local edit and a skellycam change that is not taken. A package
  or a workspace adds a publication step that the owner does not want now.

## Alternatives rejected

- An npm package or an npm workspace: rejected by the owner for now.

## Open work

See [open-work.md](../open-work.md).
