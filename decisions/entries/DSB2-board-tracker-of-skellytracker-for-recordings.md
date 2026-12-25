# DSB2 — The board tracker of SkellyTracker tracks the board of a recording

**Status:** accepted, 2026-12-24 (user). It supersedes item 5 of
[2FQR](2FQR-skellytracker-pipelines-beside-the-legacy-tracker.md) for a mocap recording and for live tracking, each
only with a pipeline.

## Decision

1. **Who detects.** With a tracking pipeline, `CharucoBoardTracker` of SkellyTracker (SkellyTracker ADR-C7BT) detects the
   board of a mocap recording. Core gives it each frame set at the same time as the pipeline call
   (`PipelineTracker.process_batch`). Core does not decide on which frames a board is detected, and it does not search the
   recording before tracking.
2. **Board type.** With the board type AUTO, the board that the tracker finds becomes the board of the run after tracking,
   with the square length of the settings. With no board, the run saves no board points and no board model.
3. **Setting.** `boardDetection` of the posthoc mocap settings is `in_view` (the default) or `every_frame`. The UI shows it
   as "Board detection", only with a pipeline and with the board on. A user fills in the frames that a run did not check with
   "Every frame" and a new run of tracking.
4. **Not checked is not "no board".** On a frame that the board tracker did not check, the board points have no
   confidence (NaN), and the recording file has `x`, `y` and `visibility` null for them. Zero stays "looked and found
   nothing". This holds only for the board points of the board tracker: each other point that a frame does not give keeps
   zero. The saved settings of the stage `observations` hold `board_detection` with `mode` and the three times of the
   search rule.
5. **Live.** With a pipeline, each camera node has its own board tracker, with the board of the settings. One camera that
   sees the board does not start the detection on the other cameras: a camera can take up to 1 s to find a board that
   comes into its view. This changes only the live view, because a recording is tracked again from its videos.
6. **Not changed: the legacy tracker and calibration.** The legacy tracker is the reference to upstream, so each board
   path that has the choice keeps the old board code with it: the search of a mocap recording and the detection on each
   frame, and the live detection with its wait of 10 frames after a miss. A calibration recording has no choice of
   tracker, so all of it keeps the old code, the search for the board type included.
7. **At the same time.** The board tracker runs at the same time as the pipeline call, and the difference that this
   makes in the pose results (see Consequences) is accepted.

## Reason

- Item 1: the board detection took about half of the tracking step with a pipeline, on each frame, and a board is in view for
  a short part of a recording. One place decides when to detect, for each application.
- Item 3: a board that comes into view can lose the frames until the next check, at most 1 s.
- Item 4: a later run can detect the board only on the frames that an earlier run did not check. For that, the file must
  tell the two cases apart.
- Item 4, only the board: with the wider rule ("each stage that did not run"), a recording of the legacy tracker could
  differ from upstream.
- Item 5: live tracking runs each camera in its own process, so "one camera sees the board" cannot keep each camera
  detecting. The old rule counts frames (10 frames after a miss), which is wrong for a camera that is not at 30 frames
  per second.
- Item 6: the legacy path goes away when the pipelines and the board tracker are proven. Until then it must give what
  upstream gives.
- Item 7: without it, the board detection adds its time to each frame set on which a board is in view.

## Consequences

- On one test recording (1,108 frame sets, 3 cameras, 30 fps), the tracker kept 294 of the 298 frame sets with board points.
  The 4 others are where the board comes into view.
- A recording with a marker that never becomes a board is checked on each frame.
- Pose results are not the same in each run. Measured on the CPU provider with YOLOX and RTMW (222 frame sets, 3
  cameras): of 88,578 saved 2D points, 1 or 2 move by about 1.8 px between two runs, and confidences change in far
  decimals. With the board off, or with the board before the pipeline call, two runs are identical. The board points are
  identical in each run. The cause is not known.

## Not decided

- The text of the recording spec of skellyspecs for item 4. This line of Core does not follow that spec and has no pin
  to it. A draft of the text is on the branch `dom/board-tracker` of skellyspecs, for the line that does. The draft has
  the wider rule (each stage that did not run on a frame). Which of the two rules stays is decided when that line takes
  this change.
- The speed of the tracking step in Core with this change. It is not measured yet.
