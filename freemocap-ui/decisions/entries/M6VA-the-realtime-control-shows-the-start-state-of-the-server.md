# M6VA — The "Real-time processing" control shows the start state of the server

**Status:** absorbed into
[freemocap-ui/src/services/server/realtime-progress.test.ts](../../src/services/server/realtime-progress.test.ts),
[freemocap-ui/src/components/control-panels/realtime-panel/realtime-processing-button.test.tsx](../../src/components/control-panels/realtime-panel/realtime-processing-button.test.tsx),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner:
request of 2026-12-08, relayed by the coordinator; the readings are of the agent).

## Decision

The owner's words: the control must not turn green until the pipeline is fully started. It must show an animation
while the start waits, and a red icon when the start fails.

1. `realtimeIndication` (`src/services/server/realtime-progress.ts`) gives the state of the control from the last
   messages of the server only. The newest `realtime_startup` task is the task of `latestRealtimeTask` in the last
   task snapshot. The pipelines are `realtime_pipelines` of the last `app_state`.
   - `starting`: the newest task is `queued` or `running`.
   - `failed`: else, the newest task is `failed`, and its `result.pipeline_id` is null or names a pipeline that the
     server still holds. Or a pipeline that the server holds is not `alive` and has an `error`.
   - `running`: else, a pipeline is `alive`.
   - `off`: else.
2. "Fully started" is the `ready` status of the server start (task `complete`). The server sets it when the first
   frame of the new pipeline with a tracking result reaches the client (`record_frame_delivery`). Thus the build of
   a model engine shows as `starting`.
3. `RealtimeProcessingButton.tsx` shows the state. `starting`: `loader-icon`, which turns. `running`:
   `live-active-icon` and the green label (the only green state). `failed`: `stop-alert-icon` in the danger colour.
   `off`: `live-icon`. The accessible description is "Starting", "Running", "Failed" or "Off". While this client has
   a request of the slice open (`isLoading`, `applyPending`) and the server reports no start, the control shows
   `loader-icon` with "Waiting for the server", as before. With `prefers-reduced-motion: reduce`, the icon does not
   turn.
4. The label, the title, `aria-pressed`, the click and the enabled state do not change. A `failed` state is not a
   mode: the next click sends a new request with the current settings.
5. A `failed` state ends when the server state changes: a new start (a new task), the removal of the failed
   pipeline (a stop, or the close of its camera group), a disconnect, or a new server.

## Reason

- The control turned green when `POST /realtime/apply` answered or a pipeline was `alive`. Both are true before
  the workers are ready (`realtime-slice.ts`, `applyRealtimePipeline.fulfilled` and `serverStateReceived`).
- The task snapshot and `app_state` are complete messages of the server (root `AGENTS.md`, self-describing
  transport). A client timer or a stored error would not be an observation of the server.

## Consequences

- A start that the server refuses before `RealtimeStartupStatus.begin` (busy rule, unavailable execution provider,
  no camera group) makes no task. The control then shows `off`, and the banner shows the error.
- `[NV]`: the real app with cameras, and a TensorRT engine build.

## Evidence

- `src/services/server/realtime-progress.test.ts`,
  `src/components/control-panels/realtime-panel/realtime-processing-button.test.tsx` and the first test of
  `e2e/realtime-processing-control.spec.ts` (the rendered control with clicks, no server).

## Open work

See [open-work.md](../open-work.md).
