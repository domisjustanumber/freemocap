# UI camera run 3: windows-rtx3070

Date: 2026-12-04. Record kind: UI-driven camera run (not the `machine_benchmarks` wrapper). Source: [JSON](2026-12-04-windows-rtx3070-ui-cameras-03.json).

This is one run. It is a measurement, not a stable baseline.

## Setup

| Item | Value |
|---|---|
| Machine | Windows 11, NVIDIA GeForce RTX 3070, 8 GiB (3563 MiB in use before the run) |
| Revisions | freemocap 0105aaca, skellycam a7a4b9a90, skellytracker e131cde6 (branch dom/sidecars-pipelines-jpegs) |
| Cameras | Logitech Webcam C930e, Logitech c922 Pro Stream Webcam, Razer Kiyo Pro |
| Camera mode | Each camera 1280x720, 30 fps, MJPG, exposure -7 |
| Left out | Four virtual NDI camera rows (disabled). One 25 fps USB camera (it failed its rate check in run 2). |
| Body detector | rtmpose, model rtmw-x-l_256x192. Provider auto, chosen trt-rtx. |
| Hands detector | mediapipe_hands. The log names no provider. |
| Measured at | The UI side (Playwright WebSocket frame times) and the server log |
| Conditions | Shared desktop, cached models, one person in view |

## 1. Matched comparison: run 2 and run 3

Scope: body real-time start with three cameras. One start is one click of Real-time processing while the preview runs. The cameras and the machine are the same in both runs. The software revisions differ (run 2: freemocap 2433a59a with local changes, skellycam ecd397795, skellytracker 28c777d2).

| Measure (one value per start) | Run 2, 2026-12-02 (2 starts) | Run 3, 2026-12-04 (3 starts) |
|---|---|---|
| Longest preview gap after the click | 1.39 s, 1.37 s | 1.33 s, 1.39 s, 1.40 s |
| Time of that gap after the click | 7.1 s, 6.3 s | 7.7 s, 6.7 s, 6.8 s |
| Click to first pipeline frame | 9.1 s, 8.3 s | 9.0 s, 8.1 s, 8.2 s |

Result: run 3 shows no change in the preview gap at the start of real-time processing. The gap is the same size as in run 2. It is still about 1.4 s. In run 3 there are also gaps of 1.0 to 1.3 s before it, and one gap of 507 ms at the click.

Limits of this comparison:

- Run 2 kept only the longest gap of each start. Run 3 kept each gap of 150 ms or more.
- Run 2 first-pipeline times come from the server send log. Run 3 times are inferred from the UI frame messages (end of the last long gap and the payload size step). The methods differ.
- The sample is 2 and 3 starts. The ranges are small. This does not prove that the same code path caused both.
- The software revisions differ. Run 2 had local changes.

## 2. Preview gaps at each real-time start (run 3)

Gaps of 150 ms or more, in ms. The preview was 29 to 31 fps before each click, with a longest gap before the click of 52 to 62 ms (109 ms before the fourth click).

| Start | Gaps (ms, at ms after the click) | Click to first pipeline frame |
|---|---|---|
| Body 1 | 507 (37), 1297 (6268), 1330 (7674), 157 (9240) | about 9.0 s |
| Hands only | none of 170 ms or more (154 at 3589, 161 at 13798) | about 4 s |
| Body 2 | 1032 (5506), 1386 (6702) | about 8.1 s |
| Body 3 | 180 (4962), 1050 (5647), 1395 (6839) | about 8.2 s |
| After untick and tick | none (pipeline had stopped, see section 5) | not applicable |

The control answered in 1.59 to 2.37 s (real-time on) and 0.29 to 0.31 s (real-time off).

## 3. Rates while the pipeline runs

| Phase | UI fps | Server delivery fps | Time per frame set |
|---|---|---|---|
| Preview before real-time | 29 to 31 | 28.8 to 30.0 | 33 ms |
| Body real-time | 29 to 31 | 29.4 to 30.1 | about 33 ms (source wait mean 15 ms) |
| Hands only real-time | 10 to 11 | 10.3 to 10.6 | about 95 ms (source wait 80 to 84 ms) |

A frame set holds one image from each of the three cameras. The payload was 389 to 420 KiB for body and 327 to 330 KiB for hands. The body rate follows the 30 fps cameras, so it is not an inference limit. The hands rate is lower than the camera rate.

## 4. One-time start costs

These are fixed costs of a run, not camera rates.

| Step | Time |
|---|---|
| Server ready | about 9 s |
| Start check (freemocap 9 checks, skellytracker 11 checks, all passed) | about 53 s (server log). The UI blocked all controls. |
| Connect answer | 5.38 s |
| Connect to preview of three cameras | 7.39 s |
| Body execution provider choice, per body start | 3758, 3682 and 1974 ms |

## 5. Rows

| Row | Result | Note |
|---|---|---|
| Repair: skeleton build off the event loop | partial | The preview still stops 1.3 to 1.4 s, twice per body start. |
| Error banner does not cover the control | pass | The banner was at y 657 to 813. The control was at y 14. A trial click worked. |
| Pipeline error goes at close | pass | Close all returned 200. No alert stayed. |
| Body 2D skeleton on all three views | pass | No 3D: there is no calibration. |
| Hands on all three cameras, correct sides | pass | Labels hand-N with right or left on each hand. |
| Untick and tick a camera | pass | Untick: 2 cameras streaming. Tick: 3 cameras at 29.5 fps. |
| Real-time processing after untick and tick | FAILED | The UI applied 2 of 3 cameras and left the re-ticked camera out. Two camera nodes read frame 291 as LAPPED and exited with code 1. The pipeline ended. |
| Close and stop | pass | Server shut down on request. Ports free. No process left. |

Commits 17cbfc1a and 8796dd8b repair both faults of the failed row. No camera run has shown the repair yet. The server log also shows LAPPED reads at debug level at the start of body runs. Only the run after untick and tick ended in an error.

No camera hung. SkellyCam had no fault.

## 6. What was not measured

- Server event loop lag.
- The count of frames with a skeleton, and the count of frames with hands.
- The count of hand identity changes. The c922 label read about hand-11, so identity changes are suspected. This is not verified.
- The MediaPipe execution provider. The log names none.
- The p99 of frame intervals. The run kept only the UI frame count per second and the gaps of 150 ms or more.
- 3D reconstruction (no calibration).
- Other systems: this run is a fact of this system only. Mark it not verified for each other system.

## Plot

![Body real-time start: run 2 and run 3](../figures/2026-12-04-windows-rtx3070-ui-cameras-03.png)

The plot has two panels (longest preview gap, click to first pipeline frame). Each dot is one start. It shows no camera image.

The raw logs and screenshots stayed on the test system. A screenshot shows a camera image, so none is stored here.
