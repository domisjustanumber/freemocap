# 4MF1 — The owner's answers to the questions of the certification work

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap](../../current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap),
[current-work-plans/02-pipeline/certification.md#full-benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark),
[current-work-plans/02-pipeline/certification.md#crash-record-and-incomplete-reports](../../current-work-plans/02-pipeline/certification.md#crash-record-and-incomplete-reports),
[current-work-plans/02-pipeline/certification.md#report-file-and-privacy](../../current-work-plans/02-pipeline/certification.md#report-file-and-privacy),
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
[current-work-plans/02-pipeline/certification.md#test-media](../../current-work-plans/02-pipeline/certification.md#test-media),
[current-work-plans/02-pipeline/certification.md#tests](../../current-work-plans/02-pipeline/certification.md#tests),
2026-12-15 (PR: pending). It was accepted on 2026-12-15 (owner).

## Decision

The owner answered the questions of `### Questions for the owner` of [open-work.md](../open-work.md) on 2026-12-15.

1. **Reason sentences** ([ADR-NG3E](NG3E-user-facing-wording-of-certification.md)). The owner reviewed the 16
   sentences. Four change, and the other 12 stay:
   - `ep-not-passed`: "its GPU provider did not pass its own check in this run";
   - `reason-lost`: "its result was kept, but its reason was lost when the run stopped";
   - `thread-not-started`: "FreeMoCap could not start this task";
   - `package-in-use`: "FreeMoCap is still using this package; restart FreeMoCap, then remove it again". The owner
     wrote two sentences. The UI puts each reason after "Remove of <EP> failed: " and joins two reasons with "; ".
     Thus the two sentences are one clause with "; ", with no capital "R" and no full stop, as the other reasons.

   All 16 sentences are now confirmed sentences of the owner.
2. **The realtime check** ([ADR-6YY0](6YY0-quick-level-budget-session-checks-and-preview-payload.md)).
   `realtime-session` passes only when `REALTIME_TRACKED` (3) frames after frame 0 are tracked. One or two tracked
   frames give `fail` with `untracked`. The check tracks in 2D only and reads no calibration: it sets
   `calibration_cleared` of its pipeline settings. The UI sentence of `realtime-session` stays. The report texts
   (`REASON_TEXTS` of `freemocap/certification.py`) of the failure codes are:
   - `untracked`: "No skeleton was found in the test frames.";
   - `session-failed`: "The test session stopped with an error." The post-hoc session check also gives this code, so
     the text names no session kind;
   - `timed-out` keeps the common text of the report format (5.3): "The check took longer than its time limit." The
     realtime copy ends its session itself after `REALTIME_DRIVE_SECONDS` (20 s). The whole copy has
     `REALTIME_TIMEOUT_SECONDS` (40 s).
3. **Setups** ([ADR-8BP8](8BP8-report-file-and-format-1-10-0.md)). The owner writes the texts of a setup question
   when a package first gets a setup.
4. **Test media in a crash record.** The report of an interrupted run lists no frames for a cancelled session
   check. This stays as it is.
5. **Blender at level quick.** A missing Blender is `not-run` with `not-installed`, shown as "Blender is not
   installed.". This stays as it is.
6. **The time of a combined file.** The file takes the earliest `created_utc` of its reports. The skellycertify
   spec can change this rule later.
7. **Duties from the overlap list of skellycam**
   ([ADR-7RFY](7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md)).
   - The request for the macOS camera permission before a run waits until skellycam has a native macOS backend.
     Today certify tests nothing on macOS.
   - "Camera <name>: wedged, please replug" is closed. The design of Part 2 and
     [ADR-3MS7](3MS7-a-wedged-camera-refuses-the-check.md) cover it.
8. **Test isolation** ([ADR-ENY6](ENY6-test-isolation-for-certification.md)). Items 2, 3 and 5 stay as they are.
   Item 4 gets an autouse guard in `freemocap/tests/conftest.py`. Item 6 ("never run pytest with
   `-p no:logging`") is dropped.
9. **Smaller choices.** These stay: the name `FREEMOCAP_TEST_MEDIA_DIR`; `BENCHMARK_FRAMES` 300 (10 s of the 30 fps
   sample, 3 cameras); at level full, only a crashed `:probe` or `:video` check fails its pair.
10. **A left-out report** ([ADR-4ZPY](4ZPY-hand-in-leaves-out-a-refused-report.md)). When the person accepts a
    report file ("send" or "opened"), each report left out of it goes in `<base data folder>/certify/left-out.json`
    (`_accept` of `freemocap/certify_app/relay.py`). `hand_in_reports()` without `include_handed_in` does not give
    it, so `pending_reports` of the `certification` state does not hold it. The button suffix and the count do not
    show it, and a later hand-in does not leave it out again. Its file stays in its store, and
    `GET /certify/hand_in` still lists it.

## Reason

- Owner, 2026-12-15: the answers to the questions.
- One tracked frame does not show that a realtime session runs. Three tracked frames do.
- A calibration of the person is not a fact of the system. With no calibration, the check gives the same result on
  each system.
- A common code has one text in the report format for each check. A text for one check only needs its own code.
- A report that a privacy rule refuses cannot go out. To count it at each hand-in tells the person nothing new.
- A view alone does not change the list: the view must stay the file that the person accepts.

## Consequences

- The list of the left-out ids does not get shorter. An id of a deleted report has no effect.
- The left-out list is a file of the shared certify folder `freemocap/certify_app/`
  ([ADR-3EPR](3EPR-shared-certify-folders-that-skellycam-copies.md)). skellycam takes it with its next copy.

## Evidence

- `test_the_realtime_session_passes_only_with_three_tracked_frames_after_frame_0` in
  `freemocap/tests/test_certification_sessions.py`.
- `test_a_report_left_out_of_an_accepted_file_leaves_the_pending_list_and_stays_on_disk` in
  `freemocap/tests/test_certify_relay.py`.
- `test_a_real_ep_pack_install_or_remove_raises_in_a_test` in `freemocap/tests/test_ep_packs.py`.

## Alternatives rejected

- **A realtime text for the common code `timed-out`.** The UI and the report show a common code with the text of the
  report format, word for word ([ADR-R8ZH](R8ZH-the-dialog-shows-the-report-texts-of-the-common-reason-codes.md)).
- **Leave out each report that a privacy rule refuses, also before a hand-in.** Then the person never sees why the
  report does not go out.

## Open work

[open-work.md](../open-work.md)
