# 3BJ7 — A failed camera is a yellow warning when another camera passed; Pass, Warning and Fail in the dialog

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
[freemocap/tests/test_start_check.py](../../freemocap/tests/test_start_check.py),
[freemocap-ui/src/certify-app-tests/start-check.test.ts](../../freemocap-ui/src/certify-app-tests/start-check.test.ts),
[freemocap-ui/src/certify-app-tests/start-check-section.test.tsx](../../freemocap-ui/src/certify-app-tests/start-check-section.test.tsx),
[freemocap-ui/src/certify-app-tests/report-markdown.test.ts](../../freemocap-ui/src/certify-app-tests/report-markdown.test.ts),
[freemocap-ui/src/certify-app-tests/full-benchmark.test.ts](../../freemocap-ui/src/certify-app-tests/full-benchmark.test.ts),
2026-12-10 (PR: pending). It was accepted on 2026-12-10 (owner, Q306 to Q318, relayed by the coordinator).

## Decision

The owner asked for "Pass" (green), "Warning" (yellow) and "Fail" (red) in the Certification dialog, and for a
camera that fails to be a named warning with its reason when the system has another camera that works. The report
files keep the camera `fail`; skellycam and skellycertify do not change. The request and the answers Q306 to Q318 are in
[evidence/3BJ7-owner-answers.md](../evidence/3BJ7-owner-answers.md): Q306 both places, Q307 presentation only, Q308 C
rule (a) not built, Q309 the camera stays usable, Q310 cameras only, Q311 and Q314 the texts, Q312 and Q316 Fail only
when no camera passed and one failed, Q313 partial is a warning, Q315 the yellow `--color-warning-text`, Q317 the full
benchmark table too, Q318 a Fail names the cameras.

[certification.md](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog) item 15
states the rules and the texts. In short:

1. Eight reason codes are notes for the FreeMoCap team (`INFO_CODES`, `CAMERA_INFO_CODES`). They have no user text,
   and a camera with only these counts as passed.
2. `camera_presentation` in `freemocap/system/certify/start_check.py` finds each camera that is not usable (`fail` or
   `partial` with a reason that is not a note, or busy) and the outcome `pass`, `warning` or `fail`. The skellycam row of
   `start_results` and `full_results` sends `camera_outcome` and `cameras` (`StartCheckCamera {name, reason}`). The
   `result` of the row stays the report's.
3. The check table and the full benchmark table read "Pass", "Warning: <camera> — <text>" and "Fail: <camera> — <text>"
   in green, yellow and red (`cameraStatus`, `statusColour`, `CAMERA_REASON_TEXT`).
4. "View report" adds only colour to the `Result` cells, by the same rule read from the file (`warnedCameras`).

## Reason

- The owner decided the presentation (Q306 to Q318). A camera that does not work is a fact about that camera, not a
  failure of the system, when another camera works.
- The server decides how to show the cameras, because only the report has the `module` and the reason of each check.
  The UI only words the codes.
- Each message stays self-describing: the row carries its camera outcome and cameras
  ([Client recovery and stable controls](../../current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls)).
- The `result` of the row stays the report's, so the hand-in list, the markers and the report files do not change.
- A reviewed camera is known to work, so it counts as passed. A busy camera was not checked, so it does not.

## Consequences

- A skellycam `fail` never kept the app locked and wrote no marker. The rule changes no lock, no marker, no bottom
  button and no gate.
- The suffix of the Certification button still counts the skellycam report as "1 failure to file", because the report
  file holds the camera `fail` (Q307).
- A busy camera beside a passed camera is now a warning ("another program is using the camera"). Before, skellycam
  read "Passed".
- `no-native-jpeg` (a failed `native-jpeg` check) and `not-built` (a clock check on Linux and macOS) make a camera
  `partial` in skellycam. Such a camera now shows as passed. The other notes never make a camera `fail` or `partial` at
  level quick.
- `over-budget` stays: skellycam gives it as the stop reason of a quick run past its time limit (`run.py`, `STOPS`).
- These rules are not built. Rule (a) of the owner needs a fact "this system was seen before" that freemocap does not
  have (Q308 C). `no-mjpg-mode` stays a reason: the report of skellycam holds only MJPG modes (`supported_modes`; the
  numbers of `<label>:detect` are MJPG only), not the raw modes (`capture_modes`), so the rule "no raw mode at 720p30 or
  more" needs a change of skellycam. `focus-not-settable` stays a reason: the focus step of skellycam stops before it
  reads `auto_supported`, so the report cannot tell if the camera has auto focus.
- skellycam detects FAT12, FAT16 and FAT32 (`FAT_NAMES` of `folder_files.py`). The text says 2 GB, the limit of FAT16;
  FAT32 has a limit of 4 GiB minus 1 byte. The owner can change the text.

## Evidence

The tests of the Status line and `freemocap/tests/test_full_benchmark.py` (the row of a full run).

## Alternatives rejected

- Change the `result` of the row to a new value `warning`: the hand-in list and other code read `result`, and the
  report keeps `fail` (Q307).
- Let the UI decide from `result` and `reason` only: `reason` names only the first failed check, so the UI cannot tell
  if a check of no camera failed.
- Add a camera reason text to skellycam: the owner decided that skellycam does not change (Q307).
- Guess the raw modes or the auto focus of a camera: the report does not hold them.

_Edited 2026-12-14 (PR: pending): link repair._
