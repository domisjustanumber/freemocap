# 7QDQ — freemocap takes skellycam from the integration checkout

**Status:** superseded by [7RFY](7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md), 2026-12-04 (owner;
PR: pending). It was accepted on 2026-12-02 (owner: "Point to their respective folders now, so you can keep up").

## Decision

1. **Source.** freemocap takes skellycam from the working checkout `../skellycam`, on the skellycam branch
   `dom/native-jpeg` (owner, 2026-12-02: "skellycam will be dom/native-jpeg"). `[tool.uv.sources]` of
   `pyproject.toml` names it as an editable path. The first source of this entry was `../skellycam-integration`,
   on `dom/integration`, for some hours on the same day.
2. **Old source.** freemocap does not use `../skellycam-sfn26-pins`. The folder stayed until the fast suite of
   freemocap passed on the new skellycam and one run with real cameras had shown frames and a recording. That run
   was on 2026-12-02. The skellycam session then removed the folder and the branch `dom/sfn26-pins`, with the
   agreement of the owner.
3. **Move.** When the skellycam session moves its integration work to another folder, the path changes to that
   folder. That change needs no new entry.
4. **Certify.** No certify run starts until skellytracker and skellycam are complete and ready (owner, 2026-12-02).
   The check rule of [ADR-D2VX](D2VX-skellytracker-from-the-working-checkout.md), item 5, applies to both packages.
5. **Push.** freemocap did not import the new skellycam on the day of the move. The branch is not pushed before one
   run with real cameras has passed (owner, 2026-12-02).

## Reason

- The owner wants freemocap to follow the work of the skellytracker and skellycam sessions as it lands, not a
  stopgap copy of the old skellycam.
- No certify run is near, so the branch does not have to stay ready to run.

## Consequences

- The migration to the frame-ring API of skellycam followed on the same day. The work that is not done is in
  [open-work.md](../open-work.md).
- The metadata lines of skellycam and skellytracker under `[tool.freemocap.workspace.sources]` name the forks of
  the owner, with the branches `dom/native-jpeg` and `dom/sidecars-pipelines-jpegs` (owner, 2026-12-02). On that
  day the fork of skellycam did not have the new `dom/native-jpeg` yet.
- CI cannot build this branch while the sources are local paths.

## Evidence

- On 2026-12-02, with skellycam at `24e9f757f` in `../skellycam`, the fast suite gave 1825 passed and 20 skipped.
- On 2026-12-02, before the migration work, with skellycam at `fd38787d8`, `uv sync --group dev` resolved with no pin conflict. `av` stayed at
  19.0.2. `uv run pytest freemocap/tests -m "not e2e and not slow" --collect-only` (pytest 8) collected 1478 tests
  and gave 55 collection errors.

## Alternatives rejected

- **Stay on `../skellycam-sfn26-pins` until the migration is complete in a separate worktree.** It was the plan of
  the freemocap session. The owner chose the direct move.

## Not repeated

- Do not judge a failure of the fast suite as a new fault before you compare it with the collection errors of the
  migration.
