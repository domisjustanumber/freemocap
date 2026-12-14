# YM2H — A recording without a calibration asks the person before it is processed

**Status:** absorbed into [current-work-plans/02-pipeline/posthoc-rebuild.md#execution-request-and-planning](../../current-work-plans/02-pipeline/posthoc-rebuild.md#execution-request-and-planning),
[freemocap-ui/e2e/auto-process-without-calibration.spec.ts](../../freemocap-ui/e2e/auto-process-without-calibration.spec.ts),
2026-12-14 (PR: pending). It was accepted on 2026-12-14 (owner, Q337: "No, stop and ask the user if they want to
process 2D only, or do a calibration to get 3D as well").

## Decision

1. "Auto Process Mocap" sends the normal Process request for the recording that ended. The request names that recording,
   not the active recording.
2. The server decides if a calibration exists. When a request for 3D names no existing calibration file, the server
   refuses it with HTTP 400 and the code `calibration_missing`. Nothing is processed.
3. After such a refusal of an automatic request, the app shows a dialog and no red banner. The title is "This recording
   has no calibration". The text is "3D processing needs a calibration. You can process 2D only now, or calibrate first
   to get 3D as well." The dialog also shows the name of the recording.
4. "Not now", Escape and the close icon close the dialog and process nothing.
5. "Process 2D only" sends a request with `stopStage` `observations` for the recording of the dialog. The run does the 2D
   tracking and saves it.
6. "Set up calibration" closes the dialog and opens the calibration set-up of the side panel. It processes nothing.
7. The app shows the dialog for one recording at a time. A later recording waits for the answer. The dialog also waits
   until the dialog "Recording Complete!" is closed.

## Reason

The automatic run is on by default. Before, a recording with no calibration gave a red banner with developer words. The
person did nothing wrong, and only the person knows if 2D is sufficient.

## Consequences

- A waiting question is not a mode. It does not disable a control and it does not stop a request.
- After a calibration, the person starts the processing of the recording. The app does not start it.
- `[NV]`: a real recording with cameras.

## Evidence

- `freemocap/tests/test_control_routes.py`: the refusal, its code and the accepted 2D request.
- `freemocap-ui/e2e/auto-process-without-calibration.spec.ts`: the dialog, its three answers, two recordings that wait,
  and a recording with a calibration.

## Alternatives rejected

- The server ends the automatic run after 2D tracking and the app shows a neutral line: the owner wants a question first.
- The app does not send the request when it knows no calibration: the app then decides from its own guess.
