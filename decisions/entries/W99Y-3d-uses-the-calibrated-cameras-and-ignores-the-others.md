# W99Y — 3D uses the calibrated cameras and ignores the others

**Status:** absorbed into
[freemocap/tests/calibration/test_3d_ignores_uncalibrated_cameras.py](../../freemocap/tests/calibration/test_3d_ignores_uncalibrated_cameras.py),
[freemocap-ui/src/components/pipeline-progress/calibration-progress/calibration-warnings.test.ts](../../freemocap-ui/src/components/pipeline-progress/calibration-progress/calibration-warnings.test.ts),
2026-12-16 (absorbed at landing; PR: pending). It was accepted on 2026-12-16 (owner, relayed by the coordinator:
choice 5 of [ADR-GKX4](GKX4-a-calibration-leaves-out-a-camera-that-sees-too-little-of-the-board.md); the details of
rules 1 to 4 are readings of the agent).

## Decision

1. **Identity.** 3D uses a recorded or live camera only when its calibration camera is sure. A subset binds only by
   camera_key. When the key of one camera is a camera_key of the calibration, only keys bind: the index pass (live)
   and the geometry matching onto other calibration cameras (post-hoc) do not run. With no key match, the rules
   before this entry stay: live binds all cameras by id, key or index, or none; post-hoc needs a calibration camera
   for each recorded camera, and the geometry matching assigns them.
2. **At least two.** 3D needs two or more calibrated cameras in use. With fewer, live is 2D only, and a post-hoc run
   stops with a text that names the recorded cameras and the calibration cameras.
3. **The ignored cameras.** A camera with no calibration camera is still recorded, tracked and saved in 2D.
   Triangulation, its reprojection diagnostics and the live geometry matching use only the calibrated cameras. The
   saved data file holds the geometry of the calibrated cameras only. A geometry with fewer cameras than videos names
   each camera by camera_key. Playback and the Blender add-on show the capture cameras of that geometry.
4. **The message.** Live: the binding reason names the ignored cameras, and the server logs it one time for each
   camera set. Each frame gives `match_kind` `unmatched` for an ignored camera. While real-time processing runs, the
   calibration panel shows "Cam N · <name> is not in this calibration: 3D ignores it and shows it in 2D only." for
   each ignored camera that `metadata.left_out_cameras` does not name, or "3D is off: it needs at least two cameras of
   this calibration." when fewer than two cameras match. Post-hoc: the run logs a warning, and the operation "match_and_triangulate"
   gives the text "Camera <id> is not in the calibration: 3D uses the other cameras. Their 2D tracking is saved."

## Reason

- On 2026-12-16 a calibration left out a camera that saw no board. The take of the same three cameras then gave no 3D,
  live or post-hoc, although two cameras had a calibration.
- A camera_key holds the `camera_id` of skellycam and its hash. Two different cameras cannot have the same key. An
  index or a camera count can fit by chance.
- The calibration of other cameras must give no 3D. A partial binding by a guess gives one camera the calibration of
  another camera.

## Consequences

- A take of three cameras with a calibration of two keyed cameras gives 3D from the two.
- A keyed take with a calibration of one of its cameras stops, also when the geometry matching could fit.
- A take with no keys (an old take or imported videos) works as before.

## Alternatives rejected

- A partial binding by index or by the geometry matching: it can bind one camera to the calibration of another camera.
- NaN geometry or NaN diagnostics for an ignored camera: it hides the reason in the numbers.
- A new server field for the ignored live cameras: `match_kind` of each frame camera holds it.

## Open work

See [open-work.md](../open-work.md).
