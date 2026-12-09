# 7RFY — skellycam from the working checkout, and its certify in the start check and the full benchmark

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#levels-and-run-order](../../current-work-plans/02-pipeline/certification.md#levels-and-run-order),
[current-work-plans/02-pipeline/certification.md#start-check](../../current-work-plans/02-pipeline/certification.md#start-check),
[current-work-plans/02-pipeline/certification.md#camera-safety](../../current-work-plans/02-pipeline/certification.md#camera-safety),
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
[current-work-plans/02-pipeline/certification.md#tests](../../current-work-plans/02-pipeline/certification.md#tests),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-04 (owner: "agree" to the build plan and
to the answers in this entry).

## Decision

This entry supersedes [ADR-7QDQ](7QDQ-skellycam-from-the-integration-checkout.md). Items 1 to 3 are the rules of
7QDQ that stay. Item 4 is changed. The other items are new. 7QDQ item 5 (no push before one run with real cameras)
was met on 2026-12-02, and no rule of it stays.

1. **Source.** freemocap takes skellycam from the working checkout `../skellycam`, on the skellycam branch
   `dom/native-jpeg`. `[tool.uv.sources]` of `pyproject.toml` names it as an editable path.
2. **Old source.** freemocap does not use `../skellycam-sfn26-pins`.
3. **Move.** When the skellycam session moves its integration work to another folder, the path changes to that
   folder. That change needs no new entry.
4. **Check.** After a change of skellycam or skellytracker, the fast suite of freemocap must pass before a certify
   run and before a push of freemocap.
5. **Run order.** The start check calls `skellycam.certify("quick")` first, then the own `certify` of freemocap, then
   the `certify` of skellytracker. The full benchmark calls skellycam, then skellytracker, then freemocap. The plan
   routes give the plans in the same order.
6. **Result.** A skellycam `fail`, `error` or crash writes nothing to `start-check.json` and never keeps the app
   locked, the same as skellytracker. A crash before the first progress message is in the part of skellycam. A
   cancel in the part of skellycam skips the later packages, and the lock stays
   ([ADR-YZC3](YZC3-start-check-required-run-and-lock.md) item 6).
7. **Cameras.** freemocap does not pick cameras. skellycam checks each detected real camera by its own rules. On
   Windows, level quick opens each of them. An open camera group refuses the check, as before
   ([ADR-FG8V](FG8V-busy-rule-and-admission-lock.md)). freemocap closes no camera by itself.
8. **Test takes.** `recording_folder` is `<base data folder>/certify` at both levels.
9. **Time.** freemocap never cuts the camera close of skellycam. Thus the start check can take more than 2 minutes.
   This is an exception to [ADR-6YY0](6YY0-quick-level-budget-session-checks-and-preview-payload.md) item 1.
10. **Stop.** While the part of skellycam runs, a stop or an abandon waits for `certify()` to return, for
    `CAMERA_CANCEL_GRACE_SECONDS` at most (38 s + 14.5 s for each camera, sized for 8 cameras), in
    `freemocap/system/certify/quick_check.py`. After that, the kill of the process tree stays as the last resort.
    The other parts keep the grace of 5 s. The owner has not decided the kill after the bound.
11. **Start method.** The certify child sets the start method `spawn` before it calls a `certify`, so that the
    camera processes of skellycam do not start with `fork`.
12. **Reports.** skellycam keeps no reports. Until it has a store, freemocap keeps each skellycam report with a
    `pass` or a `fail` in its own hand-in list, unchanged, with a new file name (`keep_report` in
    `freemocap/certification.py`).
13. **Texts.** The dialog tells what the check covers: "The cameras, freemocap's own checks and every GPU execution
    provider that has no reviewed result on this system." A fixed line under the table says: "The camera check
    opens each connected camera, records a 3-second test clip and then deletes it. Close other camera apps (for
    example LogiTune, Razer Synapse, Teams, browser tabs) first." A failed skellycam row shows the raw check name.
14. **Tests.** No test calls the real `skellycam.certify` or `skellycam.certify_plan`. An autouse fixture of
    `freemocap/tests/conftest.py` gives each test a stand-in that refuses, also in the child of a certify job.

## Reason

- The owner wants the camera checks in the prerelease.
- A camera failure must not lock the person out of the app, the same as a failure of a GPU EP.
- skellycam sets the camera controls back in the process that calls `certify()`. A kill loses that restore
  (answer S4 of the skellycam session, 2026-12-04).
- With `fork`, each camera of skellycam fails with `start-method-fork` (answer S6).
- A test with real cameras can wedge a camera on the system of the developer.

## Consequences

- The required start check at the first launch opens and stops each camera. A camera that wedges easily can stop
  until the person replugs it.
- [ADR-4TK3](4TK3-certification-work-division-run-order-and-platforms.md) item 8 waits for a green skellycam commit.
  The skellycam session named commit `9915bee66` of the branch `dom/native-jpeg` on 2026-12-04.
- The Electron close kills the process tree 10 s after `POST /shutdown` (`SHUTDOWN_GRACE_MS`), also while the part
  of skellycam runs. Item 10 then does not apply.
- The certify child still forks on Linux. Only its own children use `spawn`.
- A skellycam failure keeps the benchmark data of freemocap (`remove_data`).

## Not repeated

- Do not start a test that reaches the start check or the full benchmark with no camera stand-in.

## Open work

[open-work.md](../open-work.md)
