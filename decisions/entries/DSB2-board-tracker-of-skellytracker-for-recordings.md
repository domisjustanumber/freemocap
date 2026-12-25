# DSB2 — The board tracker of SkellyTracker tracks the board of a recording

**Status:** accepted, 2026-12-24 (user). It supersedes item 5 of
[2FQR](2FQR-skellytracker-pipelines-beside-the-legacy-tracker.md) for a mocap recording and for live tracking, each
only with a pipeline.

## Decision

1. **Who detects.** With a tracking pipeline, `CharucoBoardTracker` of SkellyTracker (SkellyTracker ADR-C7BT) detects the
   board of a mocap recording. Core gives it each frame set before the pipeline call of that frame set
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
7. **Before the pipeline call, not at the same time.** The board tracker finishes a frame set before the pipeline call of
   that frame set starts.
8. **Off until the user turns it on, with a pipeline.** In the UI, the board of a mocap run is off with a tracking pipeline
   and on with the legacy tracker, until the user sets the switch. A value that the user set applies to both. The
   default of the API, and of live tracking, does not change. When the tracking step ends, its progress row tells the
   user the time of the board detection and the number of frames with a board.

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
- Item 7: at the same time as the pipeline call, the pose results changed from run to run (see Consequences). Before the
  call, two runs give the same file, and the 2D pose points are those of a run with the board off.
- Item 8: a mocap run needs no board, and the board detection adds time. The legacy tracker keeps the behaviour of upstream
  (item 6). Live tracking with a pipeline looks for a board that is not there at most once a second, which costs little.

## Consequences

- On one test recording (1,108 frame sets, 3 cameras, 30 fps), the tracker kept 294 of the 298 frame sets with board points.
  The 4 others are where the board comes into view.
- A recording with a marker that never becomes a board is checked on each frame.
- Time of the tracking step, measured with YOLOX and RTMW on a graphics card on the same recording: 10.3 s with the board
  off, 14.6 s with "in view", 22.0 s with "every frame". Before this change it was 21.8 s.
- At the same time as the pipeline call, the tracking step took 11.8 s ("in view") and 13.8 s ("every frame"), but two runs
  differed. On the graphics card: 247,233 of 442,092 saved 2D pose points, by a median of 1.1 px, and the 3D skeleton by a
  median of about 2 mm. On the CPU provider (222 frame sets): 1 or 2 of 88,578 points. The board points were identical in
  each run. The cause is not known. It is not the load of the computer, not the image steps of OpenCV, and not the number of
  BLAS threads.

## Not decided

- The text of the recording spec of skellyspecs for item 4. This line of Core does not follow that spec and has no pin
  to it. A draft of the text is on the branch `dom/board-tracker` of skellyspecs, for the line that does. The draft has
  the wider rule (each stage that did not run on a frame). Which of the two rules stays is decided when that line takes
  this change.
