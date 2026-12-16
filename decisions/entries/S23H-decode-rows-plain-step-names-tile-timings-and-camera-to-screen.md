# S23H — Decode rows, plain step names, tile timings and camera to screen in the pipeline metrics window

**Status:** absorbed into
[current-work-plans/03-transport/message-protocol.md#kinds-flat-split-by-source](../../current-work-plans/03-transport/message-protocol.md#kinds-flat-split-by-source),
2026-12-16 (PR: pending). It was accepted on 2026-12-16 (owner: approved the four additions; the coordinator gave
the design of item 4).

## Decision

1. **Decode rows.** The legacy tracker and the realtime camera node time their JPEG decode as the stage
   `frame_decode`. The legacy tracker reads all rings first (`frame_read`), then decodes all images
   (`frame_decode`, one batch span), so `frame_read` holds no decode. The camera node decodes only for a Charuco
   detection, and the `frame_decode` span ends before the `charuco_detection` span starts. The window labels both
   "JPEG decode (frame_decode)", as it labels the 2.0 span "JPEG decode (frame.decode)". A `frame_decode` row is not
   a 2.0 span, so it does not nest in `pipeline.run`.
2. **Plain names.** The window has plain names for some skellycam ids: `opencv_retrieve` "Get frame from OpenCV
   (includes hidden JPEG decode, and on Windows the wait for the camera)", `jpeg_encode` "JPEG encode", `mkv_mux`
   "Write video to disk", `arrival_to_published`, `ui_jpeg_decode`, `ui_draw` and `receive_to_draw`. Each other id
   still gets a row with its id as the label. The tooltip of a row is the id. This changes rule 4 of
   [ADR-T295](T295-capture-step-times-in-the-pipeline-metrics-window.md) ("no list of step names") for these ids
   only.
3. **JPEG passthrough.** A camera that has capture steps and no `jpeg_encode` step gets the row "JPEG encode: Not
   needed: the camera sends JPEG" (skellycam `specs/capture-timings.md` 8.4: an absent id does not apply).
4. **Delays.** Each realtime `pipeline_timing` message carries `capture_delays`: camera id to skellycam delay id to
   the delay entry of the same summaries. A delay row has no FPS, and the window never adds it to a step.
5. **Camera to page.** Each realtime message carries `camera_to_page`: connection id to `n`, `p50_ms`, `p95_ms` and
   `max_ms` over the last second. A sample is the time from `FrameContext.timestamp` of a sent frame (the mean
   SkellyCam `arrival_ns` of its cameras) to the receipt of the page's `frameAcknowledgment` of that frame number,
   both `time.perf_counter_ns` of the server's machine. The acknowledgment does not change. A frame that the page
   skips gives no sample. Each connection keeps at most 8 frames in flight. A connection is in the table only while
   its frame relay runs, so a reconnect starts empty.
6. **Tile timings.** The main window shares the `TileTimings` of its camera tiles with the metrics window over the
   `BroadcastChannel` `freemocap-tile-timings`, never through the server. The metrics window sends `{"kind":
   "want"}` once per second. The main window switches its timings on while a request is newer than 3 s, and sends
   `{"kind": "summaries", "summaries": [...]}` once per second. The window drops the summaries when none came for
   3 s. `receive_to_draw` starts when the frame loop of the main window takes the frame, in the same pass as its
   acknowledgment.
7. **Camera to screen.** The run summary shows "Camera to page" (item 5), "Page to screen" (`receive_to_draw` of the
   slowest camera tile) and "Camera to screen, about": the sum of the two p50 values, labelled as a sum of two
   medians on two clocks, with no percentile. There is no total when a part has no value (also the display pause),
   or when more than one page gets frames. "Write video to disk" (`mkv_mux` p50 of each camera) is apart and not in
   the total, because it runs at the same time.

## Reason

- The owner wants to see where the time of a frame goes from the camera to the screen, also for the legacy tracker.
  The decode was hidden in "Frame read" and in the camera node.
- The page acknowledgment is the one point of the page that the server sees on its own clock, so "camera to page" is
  a measured value that includes the way to the page. The send-to-receipt time alone needs two clocks.
- Python and the browser have different clock origins (skellycam `specs/capture-timings.md` 4), so a total over
  both parts can only be a labelled sum of medians.
- The window-to-window channel needs no server work and keeps the UI timings off the wire
  (`specs/capture-timings.md` 8.7).

## Consequences

- "Camera to page" includes the wait of the page for its next frame loop and the way back of the acknowledgment.
  Thus the sum is a little more than the real time.
- "Camera to page" starts at the mean arrival of the cameras of the frame, not at the first camera.
- Two main windows (for example a browser and the app) give two "Camera to page" values and no total.
- The tile timings show only for a main window of the same origin as the metrics window.

## Evidence

- Code facts: SkellyCam stamps `arrival_ns` with `time.perf_counter_ns()` (`media_foundation/source.py`,
  `opencv_source.py`). The frame message carries `frame_number=FrameContext.frame_number`
  (`message_composer.py`), the client passes it to its image subscribers, and `framePass` acknowledges that number
  (`frame-pass.ts`).
- On Windows 11 with the Electron of `freemocap-ui`, a `BroadcastChannel` message goes between two sandboxed windows
  that load the same `file://` page. Other systems: [NV].
- Tests: `freemocap/tests/test_realtime_inference_adapter.py` (decode spans),
  `freemocap/tests/test_pipeline_timing_relay.py` (delays, camera to page, connections, reconnect),
  `freemocap-ui/src/services/server/server-helpers/tile-timings-channel.test.ts`,
  `freemocap-ui/src/components/pipeline-metrics/pipelineMetricsState.test.tsx`.

## Alternatives rejected

- **The tile timings through the server.** A window-to-window route exists, and per-frame UI timings stay off the
  wire.
- **"Arrival to send" on the server.** It leaves out the way to the page, which no clock measures alone.
- **A new field in the acknowledgment.** The acknowledgment controls the frame flow; it stays as it is.
- **A total with a p95.** Percentiles do not add.
