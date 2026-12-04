# UI camera run 5: windows-rtx3070

Date: 2026-12-04. Record kind: UI-driven camera run (not the `machine_benchmarks` wrapper). Source: [JSON](2026-12-04-windows-rtx3070-ui-cameras-05.json).

This is one run. It is a measurement, not a stable baseline.

## Setup

| Item | Value |
|---|---|
| Machine | Windows 11, NVIDIA GeForce RTX 3070, 8 GiB (GPU memory use before the run: not recorded) |
| Revisions | freemocap 3cb8b2a5, skellycam a24cd9824, skellytracker e131cde6 (newest commit of the sibling checkout before the run; the run did not log it) |
| Cameras | Logitech Webcam C930e, Logitech c922 Pro Stream Webcam, Razer Kiyo Pro |
| Camera mode | Each camera 1280x720, 30 fps, MJPG, exposure -7 |
| Left out | Four virtual NDI camera rows (disabled). One 25 fps USB camera (it failed its rate check in run 4). |
| Body detector | rtmpose (default). Provider auto, chosen trt-rtx. Hands detector not used. |
| Browser | A visible window, driven by a script |
| Measured at | The UI side (Playwright WebSocket frame times), the server log and the answer of the stop-recording route |
| Conditions | Shared desktop, one person in view. Whether the models were cached was not recorded. |

## 1. Matched comparison: run 3 and run 5

Scope: body real-time start with three cameras. One start is one click of Real-time processing while the preview runs. The machine and the cameras are the same in both runs. The software revisions differ.

| Measure | Run 3 (3 starts) | Run 5 (2 starts) |
|---|---|---|
| Click to first pipeline frame | 9.0 s, 8.1 s, 8.2 s | 8.7 s, 8.05 s |
| Pipeline rate in the UI | 29 to 31 fps (about 33 ms per frame set) | 30.2 fps and 30.1 fps (33 ms per frame set) |
| Pipelines that ended by a LAPPED error after untick and re-tick | 1 | 0 |
| LAPPED events at a real-time start | seen at debug level, not counted | 1 (3 log lines) in start 1, 0 in start 2 |

Result: the time to the first pipeline frame is in the same range as in run 3 (8 to 9 s). The pipeline follows the 30 fps cameras in both runs. The fault of run 3 (the UI left the re-ticked camera out and the pipeline ended with LAPPED reads) did not show in run 5: all 3 cameras were in the pipeline after untick and re-tick.

Limits of this comparison:

- Run 3 first-pipeline times are inferred from the UI frame messages (end of the last long gap and the payload size step). Run 5 times are the first pipeline frame message after the click. The methods differ.
- The sample is 3 and 2 starts.
- The software revisions differ (run 3: freemocap 0105aaca, skellycam a7a4b9a90).
- In run 5 real-time was stopped before the untick. The start after the re-tick is a new pipeline. This run does not show a pipeline that reads across a ring change.

## 2. Connect and preview (one-time start costs)

These are fixed costs of a run, not camera rates.

| Step | Time |
|---|---|
| Connect apply, three cameras (server) | 5.5 s (client: 5.56 s). No warnings. |
| Connect click to first preview of each camera | 6.83 s |
| Untick apply (server) | 0.54 s |
| Re-tick apply (server) | 4.27 s. No warnings. Ring generation 1, 2, 3. |
| Real-time apply answer, start 1 and start 2 | 2.11 s and 1.52 s |
| Real-time off | 0.31 s each |

Detect: 2 automatic calls without `user_act` and 2 button clicks with `user_act=true`.

## 3. Preview rate before real-time

| Measure | Value |
|---|---|
| Group frames in 10 s | 289 (29 fps, about 34 ms) |
| Median gap between group frames | 36 ms |
| Longest gap | 62 ms |
| Gaps of 150 ms or more | 0 |
| Server delivery | 28.1 to 30.1 fps |

A group frame holds one image from each of the three cameras.

## 4. Real-time start: the two starts

Pipeline frames in the UI over 15 s, after the first pipeline frame.

| Start | Cameras in pipeline | Click to first frame | Frames, rate | Median and longest gap | Skeleton views |
|---|---|---|---|---|---|
| 1 | 3 | 8.7 s | 453, 30.2 fps (33 ms per frame set) | 34 ms and 119 ms | 3 of 3 (2D) |
| 2 (after untick and re-tick) | 3 | 8.05 s | 451, 30.1 fps (33 ms per frame set) | 34 ms and 65 ms | 3 of 3 (2D) |

No gap of 150 ms or more in either start. The skeleton is 2D only because there is no calibration. The skeleton check used screenshots. The pixel check of the script was wrong and is not used.

Server delivery in windows of about 5 s (fps):

| Start | Windows |
|---|---|
| 1 | 26.8, 20.8, 20.9, 29.9, 29.6 |
| 2 | 28.7, 12.6, 29.7, 30.0, 29.2 |

The first windows of each start are shorter than 5 s and fall at the start of the pipeline. Delivery was 20.8 and 20.9 fps in the first two windows of start 1. It was 12.6 fps in one window of start 2 (source wait 52.7 ms). The UI rate over 15 s was 30 fps in both starts.

| Event | Start 1 | Start 2 |
|---|---|---|
| LAPPED events | 1 (3 log lines, debug level) | 0 |
| Missed 2.0 s skeleton deadlines | 1 | 2 |

A missed deadline means that the server published the frame without skeleton data. The cause is not found.

## 5. Recording (camera-group health)

A recording of 5.262 s with 3 cameras. Auto Process Mocap was off.

| Measure | Value |
|---|---|
| Frames per camera | 154 |
| Missing frames | 0 (writer: 154 rows for each camera, queue high-water 1 of 90, 0 give waits) |
| Mean frame rate | 30.01 fps (target 30) |
| Frame rate, per frame (median, mean, std, min, max) | 31.24, 30.83, 2.02, 20.82, 31.45 fps |
| Frame duration (median, mean, std, min, max) | 32.01, 32.63, 3.10, 31.80, 48.02 ms |
| Inter-camera grab range (median, mean, std, min, max) | 44.02, 46.09, 12.72, 27.71, 76.10 ms |
| Mean inter-camera sync | 46.09 ms |

The p99 was not recorded.

The run script counted 172 rows in the synchronized-video CSV of each camera. The count was wrong: each file has 18 comment lines that start with `#` and 154 data rows, which agrees with the 154 frames.

## 6. Rows

| Row | Result | Note |
|---|---|---|
| Detect with and without `user_act` | pass | 2 automatic, 2 clicks |
| Connect three cameras and preview | pass | See sections 2 and 3 |
| Real-time start 1 | pass | 3 cameras, skeleton on 3 views |
| Untick and re-tick a camera | pass | 2 previews, then 3 previews. Ring generation 1, 2, 3. |
| Real-time start 2 after re-tick | pass | All 3 cameras in the pipeline. The fault of run 3 did not show. |
| Recording | pass | 154 frames per camera, 0 missing |
| Close with the UI button | not exercised | The click of the script was blocked by the recording-complete dialog. This is a script fault. |
| Server stop | pass | Three cameras closed in about 1 s. Server exit 4.73 s after `POST /shutdown`. No process left. |

No camera hung. No wedge. 0 ERROR lines in the server log.

## 7. What was not measured

- A pipeline read across a ring change. Real-time was stopped before the untick.
- Preview gaps at a real-time start. Run 3 measured them. Run 5 measured the pipeline frame gaps only.
- The UI close button.
- The p99 of the frame intervals.
- The count of frames with a skeleton. The skeleton check used screenshots.
- Server event loop lag and GPU memory use before the run.
- 3D reconstruction (no calibration).
- The count of LAPPED debug events in run 3. The LAPPED comparison counts only the pipelines that ended.
- Other systems: this run is a fact of this system only. Mark it not verified for each other system.

## Plot

![Body real-time start: run 3 and run 5](../figures/2026-12-04-windows-rtx3070-ui-cameras-05.png)

The plot has four panels (click to first pipeline frame, pipeline rate, pipelines ended by LAPPED, the two starts of run 5). Each dot is one start. It shows no camera image.

The raw logs and screenshots stayed on the test system. A screenshot shows a camera image, so none is stored here.
