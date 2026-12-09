# RD7N — A lapped read is a dropped frame in the realtime camera node

**Status:** absorbed into
[freemocap/tests/test_realtime_inference_adapter.py](../../tests/test_realtime_inference_adapter.py), 2026-12-09 (the
owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner: approved the
fix).

## Decision

- When `CameraNode._run` (`freemocap/core/pipeline/realtime/camera_node.py`) reads a requested group frame and
  the result is `LAPPED` or `MISSING`, it does not raise. It publishes a `CameraNodeOutputMessage` with
  `dropped=True` for that frame number, with no observations and no capture times. Then it continues. It logs
  the event at DEBUG. All other results that are not `OK`, `FLAGGED`, `OVERSIZE` or `CLOSED` still raise.
- `CameraNodeOutputMessage` (`freemocap/pubsub/pubsub_topics.py`) has the field `dropped: bool = False`.
- When `RealtimeAggregatorNode._run` (`freemocap/core/pipeline/realtime/realtime_aggregator_node.py`) gets a
  dropped output for the requested frame, it discards all outputs that it collected for that frame. It sets
  `last_dropped_frame` and `last_received_frame` to that frame. Then its bootstrap request asks for the newest
  group frame. It discards each later output with a frame number that is not more than `last_dropped_frame`.
  Thus it does not wait for a frame that one camera dropped, and it does not assemble one multi-camera frame
  from different frame numbers.
- The aggregator counts the dropped group frames. It logs one WARNING with the run total, at most one time each
  `_DROPPED_FRAME_LOG_INTERVAL_SECONDS` (1.0 s). With `log_pipeline_times`, it records one `dropped_frames`
  sample (count 1) for each dropped group frame. The timing report shows it in the aggregator section.
- No new guard against a loop. The bootstrap requests a frame only when the newest group frame is more than
  `latest_requested_frame`. Thus there is at most one request for each new group frame, also when each read is
  lapped. The wait for camera outputs blocks for 5 ms on each turn.

## Reason

- skellycam `specs/frame-ring.md`, section 6.3 "Read results": "FreeMoCap treats 'lapped' as a skip in every
  reader path and counts it". It should do the same for `MISSING`.
- Before, the camera node raised on a lapped read. Each `RealtimeCameraNode-<id>` stopped with code 1, and the
  pipeline stopped.
- Observed on one Windows system, with the execution provider `trt-rtx` (Auto), in the logs of real starts of
  realtime processing:
  - 3 of 6 starts stopped in this way;
  - `start_pipeline` built the model for about 2.6 to 3.0 s in the main process (skellytracker ADR-MTC2 measured
    2.59 to 3.00 s);
  - the skeleton worker missed its 2.0 s deadline for frame N. The aggregator then requested a newer frame (N+61).
    That request arrived 1.2 to 1.3 s late;
  - the frame ring of skellycam keeps 1.0 s of history, so the requested frame was already overwritten.
- The cause of the late request is a deduction, not profiled: the model build stops the other threads of the
  main process, which include the `PubSubRelay` thread that carries the request.
- Other systems: [NV].

## Consequences

- When a ring is far ahead of the slowest ring for a long time, each request can be lapped. The pipeline then
  stays alive but publishes no frames. The WARNING tells it each second.
- The 2.0 s deadline and the start of the provider do not change.

## Evidence

- Other ring reader paths under `freemocap/`, on a lapped read:
  - `realtime_skeleton_inference_node.py` `_read_frames`: skips the camera (DEBUG). It does not count.
  - `frame_rings.py` `newest_camera_reads` (camera-only preview): skips the camera.
  - `frame_rings.py` `newest_group_frame_number` and `read_after`: read the newest frame (skellycam retries a
    lapped newest read one time). A lapped result does not raise. It sets the newest number to the
    `frame_number` of the read.
  - `frame_rings.py` `read_group_frame` (websocket frames, certification): keeps only `OK` reads.
  - `frame_rings.py` `any_ring_closed`: checks only `CLOSED`.
- `freemocap/tests/test_realtime_inference_adapter.py::LappedReadTests`: a camera node that gets a request for an
  overwritten frame publishes a dropped output and stays alive. The aggregator discards the frame, discards the
  late output of another camera, logs one warning with the count, requests the newest frame (7, not 6), and
  publishes the next complete frame. Before the fix, the camera node test failed with the `RuntimeError` "read
  LAPPED".
- A real start with `trt-rtx` after the fix: not done.
