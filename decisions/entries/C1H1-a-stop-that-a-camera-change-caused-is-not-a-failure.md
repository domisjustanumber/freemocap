# C1H1 — A stop that a camera change caused is not a failure

**Status:** absorbed into [freemocap/tests/test_realtime_lifecycle.py](../../freemocap/tests/test_realtime_lifecycle.py),
[freemocap-ui/src/services/server/realtime-progress.test.ts](../../freemocap-ui/src/services/server/realtime-progress.test.ts),
[freemocap-ui/src/components/control-panels/realtime-panel/realtime-processing-button.test.tsx](../../freemocap-ui/src/components/control-panels/realtime-panel/realtime-processing-button.test.tsx),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (the owner agreed (Q236), relayed by the coordinator).

## Decision

The agreed sentence: "a stop that a camera change caused shows a neutral state, not red "Failed"". The owner agreed
(Q236).

1. **Camera change.** A camera change is a change of the ring generation of the camera group: a camera opened or
   closed, for example an untick and a tick, or an apply of the cameras that opens a camera again. The pipeline then
   stops with `RINGS_CHANGED_STOP`
   ([ADR-0QFM](0QFM-realtime-reads-by-group-frame-ring-generation-and-close-result.md), item 3). This rule does not
   change.
2. **Server state.** `RealtimePipeline.stop_cause` is `cameras_changed` for that stop, and None for each other end.
   The entry of the pipeline in `realtime_pipelines` of `app_state` carries `stop_cause` beside `error`. Both go when
   the camera group closes. `error` keeps the stop text.
3. **Start in progress.** When the pipeline of a `running` startup stops for this cause, the next task snapshot ends
   the startup `stopped` (task `cancelled`) with the phase `cameras_changed` and the stop text as its message. Before,
   the task stayed `running`, and the control showed "Starting" with no end.
4. **Client.** `realtimeIndication` gives `stopped` when no pipeline is alive, no state is `failed`, and a pipeline
   that is not alive has the `stop_cause` `cameras_changed`. The `error` of such a pipeline does not make `failed`. A
   failed task stays `failed`, also when the cameras changed later. A refused start stays `failed`
   ([ADR-G19V](G19V-a-refused-realtime-start-is-a-failed-start-task.md)). An unknown `stop_cause` is still a failure.
5. **Control.** `stopped` shows `stop-icon` in the idle colour, with the accessible description "Stopped: the cameras
   changed". The label, the title, the click and the enabled state do not change. The next click sends a new request
   with the current settings. The state ends like `failed`
   ([ADR-M6VA](../../freemocap-ui/decisions/entries/M6VA-the-realtime-control-shows-the-start-state-of-the-server.md),
   item 5).

## Reason

- The stop is an observation of the server with a known cause, not a fault. A red "Failed" told the person that
  something broke.
- The cause comes from the server in each `app_state`, so the client needs no stored error and no text match
  (root `AGENTS.md`, self-describing transport).

## Consequences

- The close of all cameras still shows "Off": the state of a closed group has no pipeline error and no stop cause.
- The banner still shows the stop text as an error toast. That is open work in
  [freemocap-ui/decisions/open-work.md](../../freemocap-ui/decisions/open-work.md).
- `[NV]`: the real app with cameras. Only the tests below ran.

## Evidence

- `freemocap/tests/test_realtime_lifecycle.py`: the stop cause, the state entry, and a running startup that ends
  `cancelled` with the phase `cameras_changed`. `freemocap/tests/test_message_model.py`: the field in the encoded
  `app_state`. `packages/freemocap-client/tests/transport.test.ts`: the client keeps the field.
- `freemocap-ui/e2e/realtime-processing-control.spec.ts`, first test: the rendered control after a camera-change stop,
  a new click, a real failure, a refusal and a server restart.

## Alternatives rejected

- Show "Off" for this stop: the person then does not see that the cameras stopped the processing.
- Find the cause from the text of `error`: a text change would make it red again.
