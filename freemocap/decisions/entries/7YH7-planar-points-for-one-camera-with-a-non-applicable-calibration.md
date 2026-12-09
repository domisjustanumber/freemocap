# 7YH7 — Planar points for one camera with a non-applicable calibration

**Status:** absorbed into
[freemocap/tests/calibration/test_calibration_state_latch.py](../../tests/calibration/test_calibration_state_latch.py),
[freemocap/tests/calibration/test_streaming_reference_frame.py](../../tests/calibration/test_streaming_reference_frame.py),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-08 (owner: approved the fix).

## Decision

`CalibrationStateTracker.try_angulate` uses the planar path (`project_2d_observation_to_3d`) for exactly one
observation when the calibration is not applicable (`not is_applicable()`). This includes no calibration, an
invalid calibration, and a valid calibration that does not describe the live camera. Two or more observations
with a calibration that is not applicable still give `None`. The check of the reference transform at the start of
`try_angulate` does not change: with a reference transform, one observation still gives `None`.

## Reason

- Before, the planar path ran only when `not is_valid`. One live camera with a valid loaded calibration of other
  cameras got no 3D points, so the 3D view was empty.
- Planar projection needs no calibration. The aggregator already calls `try_angulate` for one camera when the
  calibration is not applicable (`realtime_aggregator_node.py`, `calibration.is_applicable() or
  len(camera_ids) == 1`), and it reprojects only when the calibration is applicable.
- `is_applicable()` is false when `is_valid` is false. Thus one condition replaces the two old checks, and the old
  `if not self.is_applicable(): return None` became dead code. It is removed.

## Evidence

- `freemocap/tests/calibration/test_calibration_state_latch.py::test_one_camera_that_the_calibration_does_not_describe_gets_planar_points`:
  one live camera that the calibration does not contain gets planar points with `errors_px=None`. Two such cameras
  get `None`.
