# 20H2 — The realtime camera node decodes a frame only for a charuco detection

**Status:** absorbed into [freemocap/tests/test_camera_node_decode.py](../../tests/test_camera_node_decode.py),
2026-12-15 (PR: pending). It was accepted on 2026-12-15 (owner).

## Decision

- `CameraNode._run` (`freemocap/core/pipeline/realtime/camera_node.py`) decodes a frame with `upright_bgr` only
  when charuco detection runs on that frame: `charuco_detector` is not `None`, the read is `OK`, and the group frame
  number is more than `charuco_skip_until_frame_number`.
- All other frames get no decode. The output message of each frame, the `FLAGGED` and `OVERSIZE` reads and the skip
  window do not change.
- The decode stays outside the span of the `charuco_detection` stage and outside `total_camera_node`, as before.

## Reason

- Before, the node decoded each `OK` frame, also when charuco detection was off or in the skip window. Nothing used
  that image.

## Consequences

- With no detection, a corrupt JPEG no longer stops the node. The owner agreed.
- `total_camera_node` does not change its meaning: it did not include the decode before, and it does not now.

## Evidence

- `freemocap/tests/test_camera_node_decode.py`: no decode with charuco off and in the skip window; one decode for
  each frame with a detection.
