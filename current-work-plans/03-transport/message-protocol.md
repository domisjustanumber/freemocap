# The Message Protocol (self-describing; no schema, no samples)

**Describes:** the wire behavior — one WebSocket carrying a stream of **self-describing messages**. There
is no schema and no samples. Every message is typed, versioned, and carries everything needed to decode
(and, for a frame, render) it, so a client holds no reconstruction state and can never decode against a
stale descriptor.

## Why

Messages are **self-describing**: each carries its own descriptor inline, so any message can be
interpreted on its own terms. The only shared invariant is the send order a one-writer lock already
guarantees.

CBOR (not JSON / MessagePack / Protobuf) because it is the standards-track self-describing *binary* format:
native byte strings carry the JPEG payload and the packed Float32 arrays directly (no base64, no
typed-array tag ambiguity). With four cameras of JPEG per frame the non-image payload is ~5%, so the
metadata channel is optimized for robustness and clarity, not bytes.

## Client recovery and stable controls

Owner requirement, 2026-11-10. Self-description protects a complex client and
server from diverging after either process fails or restarts. Every new message
must be usable on its own. Current server observations replace the client's old
operational picture. Historical errors remain diagnostics and must never gate
commands or require a page refresh to recover.

The processing control always says “Real-time processing”. Its active indication
reflects current observed processing. A failed request does not create a “Retry”
mode, disable the control, or cause the next click to replay old settings.
The next command uses the user's current settings. In-flight request tracking
supports cancellation and ignores obsolete responses after disconnect or server
replacement. It must not override a newer server snapshot.

Regression coverage must exercise the rendered control and dispatched requests
through failure, edited settings, a new attempt, independent server restart,
reconnect, and late completion from the old connection. A passing serializer or
camera replay alone does not establish client recovery.

The live tiles and the connection status follow the connection state at once
([ADR-TPG7](../../decisions/entries/TPG7-fifteen-seconds-of-silence-is-a-lost-server.md)).
When the socket closes, the client clears the camera list and the connected flag at once.
It does not wait for the reconnect delay.
The tiles then show no frame, and the status shows no camera count.
The server sends `progress` to each connection every 0.5 s.
A server that loads its models can send nothing for almost 10 s.
An open socket that gets no message for 15 s is a lost server.
A server that hangs shows as lost after 15 to 16 s.
The client then closes that socket, clears the same state and connects again.
A page that was frozen or throttled does not count its own freeze as silence.
After a reconnect, the next messages restore the state with no page refresh.

Implementation entry points are `RealtimeProcessingButton.tsx`,
`useRealtimePipelineSync.ts`, `useRealtimeStartup.ts`, `realtime-slice.ts`, and
`ServerContextProvider.tsx` under `freemocap-ui/src/`.

## The model

The stream is a sequence of **messages**. Each message declares a **kind** (which handler consumes it) and
a **shape version**, then its payload. Kinds differ only in cadence (frame every frame; the rest on
change/emit) and consumption (frames emit to renderers; the rest replace or append to a client store).

- **Decode:** every message is self-contained (CBOR, names inline).
- **Render:** a frame is also render-complete — the full model rides every frame.
- **Replace:** low-frequency state (app_state, progress) replaces its client home wholesale (idempotent).
- **Append:** log records append in connection delivery order; their envelope sequence may retain its default.
- **Degrade:** a frame whose names reference data not yet present is skipped gracefully, never silently wrong.

## The envelope (full names, never abbreviated)

| field | type | meaning |
|---|---|---|
| kind | string | which client handler consumes it |
| version | int | message-shape version (0 for now) |
| timestamp | float | source timestamp for frames; other kinds may retain the default |
| sequence | int | source frame number for frames; other kinds may retain the default |
| … | | kind-specific payload fields |

An unknown kind or an unsupported version is skipped + logged (fail soft — inbound data), never crashes
and never decodes wrongly.

## Kinds (flat, split by source)

| kind | payload | sent | client home |
|---|---|---|---|
| frame | frame_number, model_sequence, convention, cameras, models, instances, trackers, image | every frame | frame subscribers (fast) |
| log | record | on emit | LogStore (append) |
| framerate | camera_group_id, backend_framerate, frontend_framerate | on emit | FramerateStore (fast) |
| app_state | server_pid, state | connect + on change | connection slice (replace) |
| progress | snapshot of shared task registry, with server identity and revision | on change | task subscribers (replace) |
| pipeline_timing | mode, pipeline_id, camera_group_id (realtime), recording_name (posthoc), clock_domain, relay_perf_counter_ns, the task events of the newest complete frames, the stage samples and dropped-event count since the previous build, node lag, live_load, capture_steps, capture_delays and camera_to_page (realtime) | ~4 Hz, only to connections that asked | timing subscribers (replace) |

`pipeline_timing` is sent only to a connection that sent `{"pipelineTiming": true}`. The declaration
belongs to that connection: the client sends it again on every connect, so a restarted server serves it
from the fresh declaration.
Frames are the opposite: a connection gets `frame` (and `framerate`) messages until it sends
`{"frames": false}`, validated the same way (a non-boolean closes the connection with 1008). The client sends
it again on every connect, so a reconnect gets frames until then. A connection that declined frames costs no
frame work: its frame source never runs, so there is no camera JPEG resize, compose or encode for it. The
pipeline-metrics window declines frames. One server reader drains each pipeline's timing topic into a shared store;
every interested connection gets a copy of the newest build, so two windows see the same events.
A running posthoc mocap run has no pubsub: the same reader drains the bounded buffer its tracking appends to and
sends its newest tracked frames as `mode: "posthoc"`, without node lag or the staleness filter; a run that ended
sends nothing more, and the client drops a run that went silent.
Timing is off by default (`log_pipeline_times`, read when a run starts). A run started with it off still
sends its message with `log_pipeline_times_enabled: false` and no events, so the window can say so.
While a connection asks for timing, one backend thread samples skellytracker's `LiveSampler` at 1 Hz for the host
and the backend process (the inference service is a thread in it); each message carries the newest sample as
`live_load` (CPU share, memory, process CPU/RSS/VRAM, per-GPU load and VRAM by device key; any value may be
null). It rides the pipeline messages, so live load needs a pipeline; no other kind carries it. The static
system information (host, GPUs, runtime, EP status, the models of each live run) is HTTP
(`GET /freemocap/onnx/system_information`), fetched by the window on every connect.
While at least one connection asks for timing, the server sets skellycam's capture timings switch
(`log_capture_times`) on with `CameraGroupManager.set_log_capture_times(True)`. When the last such connection
ends, the server sets it off. `PipelineTimingRelay.add_interest` and `remove_interest` do this. There is no UI
setting for it. At each build, the relay calls the Python call `CameraGroupManager.capture_timings()` one time. It
does not send an HTTP request to itself. Each realtime message carries `capture_steps`: camera id to skellycam
step id to the step entry (`kind`, `cadence`, `where`, `n`, `p50_ms`, `p95_ms`, `max_ms`) of skellycam's newest
summary of each camera of its group. The server has no list of step names: each step that arrives gets one row.
The window has plain names for some ids (`opencv_retrieve`, `jpeg_encode`, `mkv_mux`, `arrival_to_published`,
`ui_jpeg_decode`, `ui_draw`, `receive_to_draw`); each other id is the label of its row, and the tooltip of a row is
its id. A camera with capture steps and no `jpeg_encode` step gets the row "JPEG encode: Not needed: the camera
sends JPEG" ([ADR-S23H](../../decisions/entries/S23H-decode-rows-plain-step-names-tile-timings-and-camera-to-screen.md)).
When skellycam has no summary (no camera, a
camera in its start-up, or a switch set on less than about 2 s before), or its `version` is not 1, the set is
empty and the window shows no capture row. This is not an error. A posthoc message has no `capture_steps`.
The window adds the capture rows to the per-stage table of its run summary. The engine is `skellycam`.
"ms/frame" is `p50_ms`, "range" is `p95_ms` and `max_ms`, and "frames" is `n`. FPS is `1000 / p50_ms`, only for
a step of cadence `frame`. A null value shows as "–". A value under 1 ms shows with 3 decimals
([ADR-T295](../../decisions/entries/T295-capture-step-times-in-the-pipeline-metrics-window.md)).

Each realtime message also carries `capture_delays`: camera id to skellycam delay id to the delay entry (`where`,
`n`, `p50_ms`, `p95_ms`, `max_ms`) of the same summaries. A delay row has no FPS, and the window never adds a delay
to a step. Each realtime message carries `camera_to_page`: connection id to `n`, `p50_ms`, `p95_ms` and `max_ms`
over the last second, only for a connection with a sample in that second. A sample is the time from
`FrameContext.timestamp` of a sent frame (the mean SkellyCam `arrival_ns` of its cameras) to the receipt of the
page's `frameAcknowledgment` of that frame number, both on `time.perf_counter_ns` of the server's machine. The
acknowledgment does not change. A frame that the page skips gives no sample. Each connection keeps at most 8 frames
in flight. A connection is in the table only while its frame relay runs, so a reconnect starts empty.

The decode and draw timings of the camera tiles (skellycam `TileTimings`) never go through the server. The main
window shares them with the metrics window over the `BroadcastChannel` `freemocap-tile-timings`: the metrics window
sends `{"kind": "want"}` once per second; the main window switches its timings on while a request is newer than
3 s, and sends `{"kind": "summaries", "summaries": [...]}` once per second; the metrics window drops them when none
came for 3 s. Each message is complete by itself. `receive_to_draw` starts when the frame loop of the main window
takes the frame, in the same pass as its acknowledgment. The run summary shows "Camera to page", "Page to screen"
(`receive_to_draw` of the slowest camera tile) and "Camera to screen, about": the sum of the two p50 values, labelled
as a sum of two medians on two clocks, with no percentile. There is no total when a part has no value (also the
display pause), or when more than one page gets frames. "Write video to disk" (`mkv_mux` p50 of each camera) is apart
and not in the total. The legacy tracker and the camera node time their JPEG decode as the stage `frame_decode`,
apart from `frame_read` and `charuco_detection`; the window labels it "JPEG decode (frame_decode)"
([ADR-S23H](../../decisions/entries/S23H-decode-rows-plain-step-names-tile-timings-and-camera-to-screen.md)).

On connect the relay sends the current value of the replace kinds (app_state), then streams frames. A
later change sends a fresh full replacement. Calibration is NOT a websocket kind: the frontend loads it
over HTTP (`loadCalibrationToml` / `loadCalibrationForRecording`), and the realtime reprojections are
already computed backend-side. The `convention` / `model` / `camera_layout` / `calibration`
replace-kinds of the earlier design were folded into the frame (they ride every frame as part of the
self-describing document) — see [../01-data-model/message-contract.md](../01-data-model/message-contract.md).

## The frame message

One frame of reconstruction + images, fully self-describing. The authoritative shape lives in
[../01-data-model/message-contract.md](../01-data-model/message-contract.md); the short form:

```
{
  kind: "frame", version: 0, timestamp: 123.456, sequence: 99, frame_number: 99, model_sequence: 0,
  convention: { units:"mm", handedness:"right", up_axis:"+z", forward_axis:"+x", rotation_frame:"local", rotation_form:"quaternion" },
  cameras: [ { id, index, rotation, image_size, intrinsics, extrinsics, world_position, world_orientation } ],
  models: [ { model_id, segments:[…], landmarks:[…] } ],
  instances: [ { instance_id, model_id, channels:[…] } ],
  trackers: [ { tracker_id, detector_type, model_id, connection_groups:[…], channels:[…] } ],
  image: <jpeg bytes>
}
```

## Framing + codec (CBOR, pinned)

CBOR (RFC 8949) is the codec. Native byte strings carry the JPEG and the packed Float32 channel data
directly. A packed Float32Array ships as a pre-serialized little-endian byte string (major type 2) — the
channel block's `columns` already self-describes the dtype, and pre-serializing sidesteps any float16
downcast (half-precision would be silent measurement loss). float32 only, never float16; scalar floats
stay float64. Definite-length maps/arrays; the encoder emits maps in documented field order. CBOR is a
codec, not framing — the envelope's kind field is the demux.

## Ordering + flow control

Single writer, ordered — the relay serializes all sends. Newest-wins for frames (a slow client receives
fewer, newer frames; a sequence gap in frame is expected). Replace/append kinds are tiny and never
dropped. Idempotence makes gaps harmless — a missed state replacement is overwritten by the next one.

## Observability + extensibility

Frame timestamp/number describe source timing and delivery gaps; task snapshot identity/revision
orders task state. Do not infer per-kind envelope counters where the sender leaves defaults. A new data type is a new
kind with a declared payload shape + a client handler — no changes to the envelope, framing, relay, or
existing kinds.

`TrackedObjectDefinition` (the TYPE) is the playback stick-figure's connection source — it belongs to the
playback path, not this wire.
