# D5NG — Cameras around a check: the app close, no Detect, a hung camera

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#busy-rule-and-locks](../../current-work-plans/02-pipeline/certification.md#busy-rule-and-locks),
[current-work-plans/02-pipeline/certification.md#camera-safety](../../current-work-plans/02-pipeline/certification.md#camera-safety),
[current-work-plans/02-pipeline/certification.md#app-close-and-exit-notice](../../current-work-plans/02-pipeline/certification.md#app-close-and-exit-notice),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-04 (owner: "agree" to each of the three
changes on 2026-12-04).

## Decision

Item 1 is an exception to [ADR-FS1H](FS1H-exit-notice-and-shutdown.md) item 1. Item 2 is an exception to
[ADR-FG8V](FG8V-busy-rule-and-admission-lock.md) item 4. Item 3 adds to
[ADR-7RFY](7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) item 7. The other items of these entries
stay.

1. **App close.** While the part of skellycam in a start check or a full benchmark runs, the answer of
   `POST /shutdown` has `camera_close_seconds` (`QuickCheckManager.camera_close_seconds`, equal to
   `CAMERA_CANCEL_GRACE_SECONDS`). Electron then waits `SHUTDOWN_GRACE_MS` plus that time before it kills the process
   tree. In all other cases Electron waits `SHUTDOWN_GRACE_MS` (10 s). The kill of the process tree stays as the last
   resort after the limit. A native message box tells the person: "FreeMoCap is closing the cameras of the camera
   check." and that FreeMoCap closes by itself when it is done.
2. **No Detect during a check.** The server refuses `/skellycam/camera/detect` with `quick-check-running` while a
   start check or a full benchmark runs. `camera_starts_admitted` does it, with the claim kind `detect`. A Detect stays
   allowed during the quick check of one pair and during an EP pack install, because they open no camera. While a
   Detect runs, its claim refuses the start of a check (`pipelines-running`). The refusal answers one request. The UI
   shows it in the error banner, and removes it when the state shows no running check. The UI does not send the
   automatic Detect while the state shows a start check or a full benchmark. It sends it when the state shows the end.
3. **A hung camera.** The start check and the full benchmark refuse with 409 `camera-not-responding` and
   `camera_ids` while `camera_group_manager.hung_camera_ids` of skellycam is not empty. The refusal is in the two
   start routes of `freemocap/api/http/certify/quick_check_router.py`, not in `pipeline_holds`. The text is "A camera
   stopped responding (<ids>). Replug it. If the check is still refused, start FreeMoCap again." freemocap reads the
   field in one function and never changes it. The field is not a decided field of the host API of skellycam. A test
   fails when skellycam removes or renames it.

## Reason

- skellycam sets the camera controls back in the process that calls `certify()`. A kill loses that restore.
- A Detect of the server during a check activates the cameras that certify streams (answer S5 of the skellycam
  session).
- `certify()` does not know the hung cameras of the server (answer S3). skellycam removes a camera from the set when
  the person unplugs it. Thus the refusal can end with no restart.
- The quick check of one pair opens no camera, so a hold in `pipeline_holds` refuses it with no reason.

## Consequences

- An app close during the part of skellycam can take about 3 minutes.
- When the person closes the window, the window is gone before Electron waits. Only the message box shows.
- No test runs Electron or the message box. [NV]: the message box on macOS and Linux.

## Alternatives rejected

- **The server exits by itself, and Electron always waits longer.** Each close of a server that hangs then waits
  about 3 minutes.
- **A new closing window or component.** A text is sufficient.

## Open work

[open-work.md](../open-work.md)
