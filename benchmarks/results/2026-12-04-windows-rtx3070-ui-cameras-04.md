# UI camera run 4: windows-rtx3070

Date: 2026-12-04. Record kind: UI-driven camera run (not the `machine_benchmarks` wrapper). Source: [JSON](2026-12-04-windows-rtx3070-ui-cameras-04.json).

This is one run. It is a measurement, not a stable baseline.

## Setup

| Item | Value |
|---|---|
| Machine | Windows 11, NVIDIA GeForce RTX 3070, 8 GiB (GPU memory use before the run: not recorded) |
| Revisions | freemocap 4bfe155e, skellycam a24cd9824, skellytracker e131cde6 (newest commit of the sibling checkout before the run; the run did not log it) |
| Scope | The start check from the Certification dialog, with four real cameras. Headless browser. One click on Start now. |
| Cameras | Logitech Webcam C930e (046d:0843), Logitech c922 Pro Stream Webcam (046d:085c), Razer Kiyo Pro (1532:0e05), one 25 fps USB camera (4c4a:4a55) |
| Camera mode | 1280x720, 30 fps, MJPG. The 25 fps camera declared 30.00 fps. |
| Left out | Four virtual NDI camera rows. The check skips them. |
| Measured at | The rows of the dialog (read every 0.5 to 1 s), the server log and the kept skellycam report |
| Conditions | Shared desktop. The relay was off, so the run sent nothing. |

## 1. Result

| Part | Checks | Result | Time |
|---|---|---|---|
| skellycam | 61 planned, 55 report rows | Failed: `cam.media-foundation.4c4a-4a55.0:rate` | about 32 s (34 s from the click) |
| freemocap | 9 | Passed | about 21 s |
| skellytracker | 11 | Passed | about 28 s |
| Whole check | | Ended | 84.6 s (server estimate: 103 s) |

The part times come from rows that the run read every 0.5 to 1 s. They carry that error.

## 2. Skellycam part: processing order

The part opens each camera, checks its rate, records a 3 s take and closes the cameras. The times are seconds from the click on Start now (server log).

| Step | Time from the click | Note |
|---|---|---|
| Camera manager starts | 8.5 s | 4 cameras |
| Camera readers created | 9.6, 9.9, 10.3 and 10.6 s | C930e, 25 fps camera, c922, Kiyo Pro. About 0.3 s between cameras. |
| Frame rings created | 11.5 s | 106.0 MiB for 4 cameras |
| Rate check of the 25 fps camera fails | 13.5 s | declared 30.00 fps, measured 25.73 fps |
| 25 fps camera closed | 13.8 s | |
| Take | 21.4 to 24.6 s | 3 s |
| Close requested | 25.7 s | |
| Three cameras closed | 26.0 to 27.0 s | |
| Rings unlinked | 27.1 s | |
| Skellycam row reads Done | 35.3 s | Time after the unlink: the last checks of the report (see section 5) |

The 3 s take had 91 rows for each of the three cameras and 0 missing. The queue high-water mark was 1 of 90 items and there were 0 give waits. The take folder was deleted.

Readers released in 380 ms (C930e), 334 ms (c922) and 1286 ms (Kiyo Pro). The camera manager closed 1.44 s after the close request.

## 3. Report rows of the skellycam report

The kept report has format 1.7.0 and 55 rows.

| Camera | Pass | Record-only | Fail | Not run |
|---|---|---|---|---|
| Logitech Webcam C930e | 11 | 2 | 0 | 0 |
| Logitech c922 Pro Stream Webcam | 11 | 2 | 0 | 0 |
| Razer Kiyo Pro | 11 | 2 | 0 | 0 |
| 25 fps USB camera | 3 | 2 | 1 (`rate`, reason `rate-low`) | 1 (`prior-check-failed`) |
| System and session rows | 6 | 3 | 0 | 0 |
| Total | 42 | 11 | 1 | 1 |

The evidence of the report is not valid (`no-commit`, `modified-tree`).

## 4. One-time costs

| Step | Time |
|---|---|
| Server ready | 6.2 s |
| Start check, whole | 84.6 s |
| Server exit after `POST /shutdown` | 3.5 s |
| Whole run | 127.7 s |

## 5. Failures and findings

| Row | Result | Note |
|---|---|---|
| 25 fps camera rate check | FAILED | Declared 30.00 fps, measured 25.73 fps. The camera has a 25 fps cap. This is the expected result for this camera. |
| `session:exit` | record-only, `hung-at-exit` | Known skellycam fault. Its check process waits 5 s for a logging thread at exit. All cameras were closed before it. |
| Crash record of the running check | WARNING | The server could not write `running-check.json` (PermissionError, access denied on the rename of the temporary file). The check went on and ended normally. The run did not find the cause. |
| Detect during the skellycam part | pass | The server answered 409 `quick-check-running` after 0.9 ms. No automatic Detect ran after the check. |
| Cameras closed, rings unlinked, no take folder left | pass | |
| Server stop | pass | Exit 3.5 s after the request. No process left. |
| Hand-in file | not verified here | The run notes say the file builder accepted the report (16405 bytes). The kept logs do not show the size. Nothing was sent. |

No camera hung.

## 6. What was not measured

- The frame rate, ms per frame, p99 and synchronization of the 3 s take. The log has only row counts and missing counts.
- The time of each single check inside a package. Only the package rows were timed.
- GPU memory use before the run.
- The skellytracker revision. The run did not log it.
- Other systems: this run is a fact of this system only. Mark it not verified for each other system.

## Plot

![Start check: packages and cameras](../figures/2026-12-04-windows-rtx3070-ui-cameras-04.png)

The plot has two panels (the three packages, the cameras of the skellycam part). It shows no camera image.

The raw logs and screenshots stayed on the test system. A screenshot can show a camera image, so none is stored here.
