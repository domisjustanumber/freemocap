# GKX4 — A calibration leaves out a camera that sees too little of the board

**Status:** absorbed into
[freemocap/tests/calibration/test_calibration_left_out_cameras.py](../../freemocap/tests/calibration/test_calibration_left_out_cameras.py),
[freemocap-ui/src/components/pipeline-progress/calibration-progress/calibration-warnings.test.ts](../../freemocap-ui/src/components/pipeline-progress/calibration-progress/calibration-warnings.test.ts),
2026-12-16 (absorbed at landing; PR: pending). It was accepted on 2026-12-16 (owner, relayed by the coordinator:
behaviour 1 and 2 of the brief; the details of rules 1, 4, 6 and 7 are readings of the agent).

## Decision

1. **Criterion.** The calibration leaves out a recorded camera when one of these is true:
   - no frame has at least 7 detected Charuco corners (the rule that starts the intrinsics);
   - no frame gives a board pose;
   - the camera is not in the largest set of cameras that share board views. The pose graph must be connected. With
     two sets of the same size, the set with the first recorded camera stays.
2. **The other cameras.** The calibration calibrates the cameras that stay. Their numbers are the numbers of a
   calibration of only these cameras, also for the ChArUco ground plane. All recorded cameras take part. The real-time
   switch of a camera does not change the cameras of a calibration.
3. **Failure.** The calibration fails only when fewer than two cameras stay. The error names each left-out camera and
   its reason.
4. **The file.** `metadata.left_out_cameras` of the result and of the saved TOML holds camera id -> reason. A camera
   that stays keeps its recorded `index`. Thus the index pass of the live binding does not bind a left-out camera to
   the calibration of another camera.
5. **The result in the UI.** The calibration panel shows one warning for each camera of
   `metadata.left_out_cameras` of the loaded calibration: "Camera <id> is not in this calibration: <reason>."
6. **During a calibration recording.** The calibration panel shows one warning for each open camera that has not seen
   the board yet: "Cam N · <name> has not seen the board yet." A camera has seen the board when one charuco block of
   the live overlay shows at least one inner corner, the rule of the charuco line
   ([ADR-6GRW](../../freemocap-ui/decisions/entries/6GRW-charuco-line-on-a-live-tile.md)). The warning goes when the
   camera sees the board. A camera with no live charuco detection gets this warning: "Cam N · <name> is not checked
   for the board: real-time charuco detection does not run for it." No live detection means that the camera is not
   in a running real-time pipeline, or that charuco tracking is off.
7. **Readers of a calibration with a left-out camera.** The live binding stays all or nothing: a live set with the
   left-out camera does not bind, and the real-time pipeline gives 2D only. Post-hoc 3D of a recording that has a
   camera with no calibration camera stops with a text that names the cameras of both.

## Reason

- On 2026-12-16 three cameras recorded a calibration. One camera pointed at a wall and saw no corner in 276 frames.
  The whole calibration failed, although two cameras saw the board.
- A camera that shares no board view cannot get a place in the pose graph. The graph of the old code failed with
  "Cannot build connected calibration graph".
- A renumbered index can bind the left-out camera to the calibration of another camera.
- The real case had the unseen camera switched off for real time. The live pipeline then has no detection for it, so
  "not seen" would be false for that camera.

## Consequences

- A take that has the left-out camera gets no 3D from this calibration, post hoc and live. The person must calibrate
  again with that camera, or record without it.
- The UI warning during the recording uses a lower bar (one corner) than the calibration (7 corners in one frame).
  A camera with only a few corners has no warning, but the result names it.

## Alternatives rejected

- Calibration that follows the real-time switch of each camera: the owner does not want it.
- New indices 0 to N-1 for the cameras that stay: the index pass can then bind a left-out camera to the calibration of
  another camera.
- A partial live binding or post-hoc 3D with the calibrated cameras only: it is a new feature of the readers. It is in
  the open work.
- The 7-corner rule in the UI: it is a second copy of a rule of the server.

## Open work

See [open-work.md](../open-work.md).
