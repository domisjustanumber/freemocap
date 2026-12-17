# P2FR — A camera-change stop shows the idle icon, not a stop icon

**Status:** absorbed into [freemocap-ui/src/components/control-panels/realtime-panel/realtime-processing-button.test.tsx](../../src/components/control-panels/realtime-panel/realtime-processing-button.test.tsx),
[freemocap-ui/src/services/server/realtime-progress.test.ts](../../src/services/server/realtime-progress.test.ts),
2026-12-16 (PR: pending). It was accepted on 2026-12-16 (owner, live test of 2026-12-16).

## Decision

1. When `realtimeIndication` gives `stopped`, the "Real-time processing" control shows the idle `live-icon`, as for
   `off`. It does not show `stop-icon`.
2. The hidden status text stays "Stopped: the cameras changed". The neutral line of `OperationNotices` stays
   ([ADR-H69Y](H69Y-a-camera-change-stop-shows-as-a-neutral-line.md)).

This replaces only the icon of item 5 of
[ADR-C1H1](../../../decisions/entries/C1H1-a-stop-that-a-camera-change-caused-is-not-a-failure.md). The other rules of
that entry do not change.

## Reason

The owner said: "Realtime Processing icon shouldn't show a stop icon when stopped - just go back to the idle state." A
stop icon on a control that is stopped reads as an action to stop.

## Evidence

- `src/components/control-panels/realtime-panel/realtime-processing-button.test.tsx`: the control after a camera-change
  stop.
- `e2e/realtime-processing-control.spec.ts`, first test: the rendered icon after a camera-change stop.
