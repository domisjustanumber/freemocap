# YPC3 — A change of the realtime camera set restarts real-time processing

**Status:** absorbed into [freemocap-ui/src/store/realtime-restart-listener.test.ts](../../src/store/realtime-restart-listener.test.ts),
[freemocap-ui/src/store/realtime-two-clients.test.ts](../../src/store/realtime-two-clients.test.ts),
2026-12-16 (PR: pending). It was accepted on 2026-12-16 (owner, live test of 2026-12-16, and the answer about a lost
camera of the same day).

## Decision

`src/store/realtime-restart-listener.ts` keeps real-time processing on the cameras of its set. The set is each camera
that is ticked, is in the realtime set (the switch of its row), streams, and is not benched (item 7).

1. **Restart.** While processing runs, or a camera change stopped it (`stopped`,
   [ADR-C1H1](../../../decisions/entries/C1H1-a-stop-that-a-camera-change-caused-is-not-a-failure.md)), a different set
   restarts it with the set. A running pipeline closes first. The start sends `realtimeCameraIds` and no camera
   configs, so it opens, closes and retries no camera.
2. **Off.** When processing is off or failed, a change of the set starts nothing.
3. **Last camera.** When the user takes the last camera out of the set (an untick or the switch), processing stops.
   A start with an empty set is refused. It is not a start with all cameras. An empty camera list (no detection yet)
   is not a choice of the user and changes nothing.
4. **Lost camera.** A camera that stops streaming leaves the set: processing goes on with the cameras that stream.
   When the camera streams again and the user still has it ticked and in the realtime set, a restart takes it back.
   With no camera left, processing stays as the server reports it, with the line "Stopped: the cameras changed". The
   first camera that streams again starts it. A Close of the tile of a lost camera is an untick: the camera comes back
   only after the user ticks it again. A Close of a camera that is already out of the pipeline causes no restart.
5. **Cause.** Only a change of the camera facts of this client causes a restart: its tick, its realtime switch, or a
   camera of its set that is lost or streams again while it stays in the group. A changed pipeline alone never causes
   a restart, so two clients with different sets do not restart each other, and a manual start of one client does not
   restart in the other. The change stays pending while the restart waits. It is cleared when the restart is sent,
   when the alive set already fits, at a stop by the user, and when processing is off or failed.
6. **Order.** A restart waits 500 ms after the last change, so quick changes end in one restart with the last set. It
   waits while a request of the realtime slice runs, a start runs, a camera request of `@skellycam/cameras` runs, or a
   camera of the set opens. A new change cancels a restart that waits. The close and the start of one restart run as
   one step. A stop by the user (`realtimeUserStopped`) cancels a restart that waits, and stops the start after a
   close that runs. A plan whose close the server refused is not tried again until the plan changes.
7. **Flapping camera.** A camera that is lost two times in 60 s is benched: it does not come back by itself. A tick or
   a switch change of that camera, a stop by the user, or the end of processing clears the bench.
8. **Recording.** During a recording no restart starts. The restart waits for the end of the take, because a restart
   during a take breaks the realtime files of the take (`output_data/charuco_observations_realtime.pkl`).

This replaces the part of item 1 of ADR-C1H1 that a camera change ends real-time processing until the next click.
The server rule does not change: a change of the ring generation still stops the pipeline with `cameras_changed`.

## Reason

- The owner said: "Adding/removing a camera from the Realtime Pipeline must restart the pipeline." The owner also
  decided that a lost camera must not stop processing for the other cameras.
- The server already gives each fact as a message: the state of each camera, the pipeline and its camera ids, and the
  stop cause. The client restarts from the current observation only (root `AGENTS.md`, self-describing transport). The
  control keeps its label, and no old error gates it.

## Consequences

- A camera that flaps and that SkellyCam opens again changes the ring generation each time. Each change stops the
  pipeline at the server, and this listener starts it again with the steady cameras. To stop that, the server must
  ignore a ring change of a camera that is not in the pipeline.
- `[NV]`: the real app with cameras. The test drives the store with fake server messages.

## Evidence

- `src/store/realtime-two-clients.test.ts`: two stores on one fake server with different sets. A manual start in one
  gives no restart in the other, and a lost camera ends in a steady state. Before item 5, the two clients restarted
  each other with no end.
- `src/store/realtime-restart-listener.test.ts`: lose one of three, return, a flapping camera, a stop by the user
  before and during a restart, lose the last camera and its return, off, a recording, a Close of a lost camera and its
  next tick, and the removal of the last camera.
- Code facts: `CameraGroup._close_ended_ring` of skellycam closes the ring of a camera whose process ended, so a lost
  camera changes the ring generation at its loss and not at its Close. `_apply_realtime_pipeline_steps` of
  `freemocap/app/freemocap_application.py` only updates the config of an alive pipeline, so a restart closes first.

## Alternatives rejected

- Restart at the server when the set changes: the set is a choice of the UI, and the server has no record of it.
- Send the selected camera configs with the restart: the server would then open a failed camera again.
