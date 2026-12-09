# T295 — Capture step times of skellycam in the pipeline metrics window

**Status:** absorbed into
[current-work-plans/03-transport/message-protocol.md#kinds-flat-split-by-source](../../current-work-plans/03-transport/message-protocol.md#kinds-flat-split-by-source),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-08 (owner: approved the design of
this feature).

## Decision

1. **Switch.** While at least one connection asks for pipeline timing (`{"pipelineTiming": true}`), the server sets
   skellycam's capture timings switch on with `CameraGroupManager.set_log_capture_times(True)`. When the last such
   connection ends, the server sets it off. `PipelineTimingRelay.add_interest` and `remove_interest` do this. There
   is no new UI setting.
2. **Read.** At each build, the relay calls skellycam's Python call `CameraGroupManager.capture_timings()` one time.
   It does not send an HTTP request to itself.
3. **Message.** Each realtime `pipeline_timing` message has the field `capture_steps`: camera id to skellycam step
   id to the skellycam step entry (`kind`, `cadence`, `where`, `n`, `p50_ms`, `p95_ms`, `max_ms`). It holds only
   the cameras of the camera group of that pipeline. A posthoc message has no `capture_steps`.
4. **No list of step names.** The server and the UI have no list of skellycam step names. Each step that arrives
   gets one row. Thus the OpenCV steps (`opencv_retrieve`, `jpeg_encode`), the Media Foundation step
   (`camera_sample_copy`) and a new skellycam step show with no change in freemocap.
5. **Empty set.** When skellycam has no summary (no camera, a camera in its start-up, or the switch was set on less
   than about 2 s ago), `capture_steps` is empty and the window shows no capture row. There is no error.
6. **Version.** When the `version` of `capture_timings()` is not 1, `capture_steps` is empty (skellycam
   `specs/capture-timings.md` 6.7: a display shows no numbers for a version that it does not know).
7. **Row.** The window adds the rows to the per-stage table of its run summary. The label is the camera id and the
   step id. The engine is `skellycam`. "ms/frame" is `p50_ms`. "range" is `p95_ms` and `max_ms`. "frames" is `n`.
   FPS is `1000 / p50_ms` only for a step of cadence `frame`. A null value shows as "–". A value under 1 ms shows
   with 3 decimals.

## Reason

- The owner asked for the capture step times of skellycam in the metrics window, with the design above.
- A switch that follows the window costs nothing when no metrics window is open. It needs no setting.
- A list of step names in freemocap would hide the steps of one back-end, or a new step of skellycam. skellycam
  `specs/capture-timings.md` 6.7 tells a display to show an unknown step id with the id as its label.
- The message stays independently interpretable: each message carries the full newest set for its group.

## Consequences

- The capture rows show only in the run summary. The run summary shows only for a running pipeline with
  `log_pipeline_times` on. With it off, the window shows its "timing off" notice and no capture row, but the
  switch of skellycam is on while the window is open.
- The window does not show the delays of a summary (`arrival_to_published`). The server sends only the steps.
- The window does not say "capture timing off" when skellycam gives `log_capture_times: false`. It shows no
  capture row.
- A host that sets the switch of skellycam through `POST /skellycam/camera/timings` loses its setting when the last
  metrics window closes.

## Evidence

- Code facts: skellycam `skellycam/core/camera_group/camera_group_manager.py`, `set_log_capture_times` and
  `capture_timings`; skellycam `skellycam/core/capture_timings.py`, `build_summary`. skellycam ADR-GZS7 decides the
  route `POST /skellycam/camera/timings`, which this feature does not use.
- `freemocap/tests/test_pipeline_timing_relay.py::test_capture_timings_follow_the_interest_and_each_step_that_arrives_goes_to_its_group`
  uses a real skellycam `CameraGroupManager` and real `build_summary` output.
- `freemocap-ui/src/components/pipeline-metrics/pipelineMetricsState.test.tsx`, the test "each capture step that the
  server sends shows as one row, with no list of step names", decodes a CBOR message, ingests it and renders the
  table.

## Alternatives rejected

- **Set the switch from `log_pipeline_times` (skellycam `specs/capture-timings.md` 8.2).** The owner chose the
  switch that follows the metrics window.
- **An HTTP request of the server to its own route.** The Python call is public and has no network path.
- **A new websocket message kind or a new window.** The existing `pipeline_timing` message and table are enough.
