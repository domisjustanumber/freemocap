# DSB2 — The board tracker of SkellyTracker tracks the board of a recording

**Status:** accepted, 2026-12-24 (user). It supersedes item 5 of
[2FQR](2FQR-skellytracker-pipelines-beside-the-legacy-tracker.md) for a mocap recording that a pipeline tracks, and for
live tracking.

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
4. **Not checked is not "no board".** A tracker stage that did not run on a frame has no confidence in memory (NaN). The
   recording file then has `x`, `y` and `visibility` null for its points. Zero
   stays "ran and found nothing". The saved settings of the stage `observations` hold `board_detection` with `mode`
   and the three times of the search rule.
5. **Calibration recordings.** With the board type AUTO, the search of the board tracker finds the board type, and Core
   reads only the frames that the tracker checks. The tracking of the recording does not change: each frame, one process
   for each camera.
6. **Live.** Each camera node has its own board tracker, with the board of the settings. One camera that sees the board
   does not start the detection on the other cameras: a camera can take up to 1 s to find a board that comes into its view.
   This changes only the live view, because a recording is tracked again from its videos.
7. **Not changed.** A recording that the legacy tracker tracks: the search of the recording and the detection on each frame
   stay.

## Reason

- Item 1: the board detection took about half of the tracking step with a pipeline, on each frame, and a board is in view for
  a short part of a recording. One place decides when to detect, for each application.
- Item 3: a board that comes into view can lose the frames until the next check, at most 1 s.
- Item 4: a later run can detect the board only on the frames that an earlier run did not check. For that, the file must
  tell the two cases apart.
- Items 5 and 6: a calibration recording and live tracking run each camera in its own process, so "one camera sees the
  board" cannot keep each camera detecting. A calibration needs each frame. Live had a rule that counted frames (10 frames
  after a miss), which is wrong for a camera that is not at 30 frames per second.
- Item 7: the legacy path is the reference to upstream.

## Consequences

- On one test recording (1,108 frame sets, 3 cameras, 30 fps), the tracker kept 294 of the 298 frame sets with board points.
  The 4 others are where the board comes into view.
- A recording with a marker that never becomes a board is checked on each frame.

## Not decided

- The text of the recording spec of skellyspecs for item 4. This line of Core does not follow that spec and has no pin
  to it. A draft of the text is on the branch `dom/board-tracker` of skellyspecs, for the line that does.
- The speed of the tracking step in Core with this change. It is not measured yet.
