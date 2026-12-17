# Decision log of `freemocap/`: historical entries

These entries are `rejected`, `superseded by XXXX`, `absorbed into <path>#<anchor>`,
`evidence; used by XXXX`, `evidence; replaced by XXXX` or `done`. They are not in the read path. Read an entry here only to find
the reason for a decision. The [index](README.md) has the Active and Proposed entries. The Rules are
in the root log: [root Rules](../../decisions/README.md#rules).

### Historical

| # | Decision | Status |
|---|----------|--------|
| [VD3P](entries/VD3P-one-mapping-engine-the-prepared-tracker-mapping.md) | One mapping engine: `PreparedTrackerMapping`; the scalar engine is deleted; a NaN point is absent | absorbed into [freemocap/tests/mapping/test_tracker_mapping_batch.py](../tests/mapping/test_tracker_mapping_batch.py) |
| [20H2](entries/20H2-the-realtime-camera-node-decodes-a-frame-only-for-a-detection.md) | The realtime camera node decodes a frame only when charuco detection runs on it | absorbed into [freemocap/tests/test_camera_node_decode.py](../tests/test_camera_node_decode.py) |
| [JN12](entries/JN12-annotated-take-videos-in-mjpeg-mkv.md) | Annotated video of a take camera: only `.annotated.mkv` (JPEG blocks) and `.annotated.csv`, no MP4, manifest `files` items; playback and status list the MKV | absorbed into [freemocap/tests/test_annotated_take_video.py](../tests/test_annotated_take_video.py) |
| [3GQR](entries/3GQR-a-take-calibration-binds-to-live-cameras-by-camera-key.md) | Take sources from the manifest; the TOML holds `camera_key`; the live bind matches by key | absorbed into [freemocap/tests/test_video_source_assignment.py](../tests/test_video_source_assignment.py), [freemocap/tests/calibration/test_calibration_metadata.py](../tests/calibration/test_calibration_metadata.py), [freemocap/tests/calibration/test_calibration_camera_binding.py](../tests/calibration/test_calibration_camera_binding.py) |
| [RD7N](entries/RD7N-a-lapped-read-is-a-dropped-frame-in-the-realtime-camera-node.md) | A lapped read is a dropped frame in the camera node; the aggregator counts it and requests the newest frame | absorbed into [freemocap/tests/test_realtime_inference_adapter.py](../tests/test_realtime_inference_adapter.py) |
| [7YH7](entries/7YH7-planar-points-for-one-camera-with-a-non-applicable-calibration.md) | One camera with a non-applicable calibration gets planar points | absorbed into [freemocap/tests/calibration/test_calibration_state_latch.py](../tests/calibration/test_calibration_state_latch.py), [freemocap/tests/calibration/test_streaming_reference_frame.py](../tests/calibration/test_streaming_reference_frame.py) |
| [SNA3](entries/SNA3-the-stop-of-the-server-waits-5-s-for-open-requests.md) | At a stop, the server waits at most 5 s for open requests, then runs its shutdown | absorbed into [freemocap/tests/test_server_failure.py](../tests/test_server_failure.py) |
| [Z7EQ](entries/Z7EQ-full-benchmark-requests-the-opencv-checks-on-macos-and-linux-only.md) | Full benchmark: OpenCV checks of skellycam on macOS and Linux only | absorbed into [current-work-plans/02-pipeline/certification.md#full-benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark) |
