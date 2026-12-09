# 0QFM — Realtime reads by group frame, the ring generation, and the close result at exit

**Status:** absorbed into [freemocap/tests/test_capture_group.py](../../freemocap/tests/test_capture_group.py),
[freemocap/tests/test_realtime_inference_adapter.py](../../freemocap/tests/test_realtime_inference_adapter.py),
[freemocap/tests/test_realtime_lifecycle.py](../../freemocap/tests/test_realtime_lifecycle.py),
[freemocap/tests/test_server_failure.py](../../freemocap/tests/test_server_failure.py), 2026-12-09 (the owner asked
for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-04 (owner: yes to the removal of the
arrival check, to the stop on a camera change and to the fatal error for a camera that does not close at exit).

## Decision

1. **Group frame.** The realtime pipeline names each frame by its group frame. Group frame `g` of a ring is ring
   frame `g - first_group_frame` (skellycam `specs/host-api.md` section 5). A ring whose `first_group_frame` is -1
   has no frame yet. The newest group frame is the minimum, over the cameras, of
   `first_group_frame + newest ring frame`. The camera node, the skeleton inference node, the aggregator and the
   preview of a processed frame read through `read_group` of `freemocap/core/pipeline/realtime/frame_rings.py`.
2. **No arrival check.** The check that stopped realtime processing when the frames of one group frame arrived more
   than 250 ms apart goes. Its limit "no realtime processing below 5 fps" goes with it.
3. **Ring generation.** `CaptureGroup` gets the ring generation and the ring infos together from one
   `ring_snapshot()` (host-api.md section 3). The pipeline stops when the `ring_generation` of the group differs from
   the value at the start. The stop text of [ADR-R5WP](R5WP-camera-rows-follow-the-skellycam-ui.md) item 9 stays. It
   is now true: a new start reads a ring that was made again by group frame.
4. **Stand-in rings.** The stand-in camera group of the certify checks and the mock camera group of the e2e tests
   call `set_first_group_frame(0)` before the first write. Each gives `ring_snapshot()` with no lock, because no
   thread changes its rings.
5. **Close result at exit.** `close_cameras_before_exit` of `freemocap/api/http/app/shutdown.py` calls
   `close_camera_groups_before_exit`. When the result names a camera, it logs the result at the error level and sets
   `app.state.fatal_error` to `CamerasNotClosed(result)`, if no earlier fatal error is set. The server then stops with
   "Server stopped after a fatal application error", and its exit status is not 0. `POST /shutdown` still answers
   200. The lifespan end uses the same function.

## Reason

- After an untick and a tick, the new ring starts at ring frame 0. A read by ring frame then gave LAPPED, and the
  worker stopped with exit code 1 (real cameras, 2026-12-04, skellycam `a7a4b9a90`).
- skellycam publishes `first_group_frame`, `ring_generation` and `ring_snapshot()` as its host API. With the group
  frame, the frames of one group frame have one gate count, so the arrival check has no cause.
- `CaptureGroup` is made on a worker thread. host-api.md section 3 forbids a read of `ring_infos` and of the
  generation one after the other on such a thread.
- The owner decided on 2026-12-02 that a camera restart ends realtime processing until the user starts it again
  ([open-work.md](../open-work.md)). Thus item 3 keeps the stop.
- A camera process that still runs, or a ring that did not close, after the exit is a fault of the system. A log line
  alone hides it. The exit status shows it to the parent process.

## Consequences

- The camera-only preview still reads `ring_readers` of the group and pairs each camera by its newest frame. That is
  open work.
- The first group frames of a camera that starts after its partners have no partner frame. The pipeline waits for the
  slowest camera, as before.

## Evidence

- Tests: `freemocap/tests/test_capture_group.py` (a ring made again at group frame 10 next to a ring at 0; a ring at
  -1; a generation change), `test_realtime_inference_adapter.py` (camera node and inference node at an offset),
  `test_server_failure.py` (the close result). The real `preview-payload` and `realtime-session` checks pass on the
  stand-in group. No run with real cameras.

## Alternatives rejected

- **Rebuild the pipeline at a generation change.** The owner chose the stop. A rebuild is a later choice.
- **Keep the arrival check as a second guard.** It stops realtime processing below 5 fps for no cause.
- **Answer `POST /shutdown` with 500.** The close is done, and the server stops in each case. The exit status tells
  the parent.

## Not repeated

- Do not compare ring frame numbers of two rings. They are equal only while both rings have the same
  `first_group_frame`.
- Do not read `ring_infos` and `ring_generation` one after the other off the event loop. Use `ring_snapshot()`.

## Open work

[open-work.md](../open-work.md)
