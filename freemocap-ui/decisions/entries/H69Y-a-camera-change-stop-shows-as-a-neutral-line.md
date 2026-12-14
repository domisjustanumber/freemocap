# H69Y — A camera-change stop shows as a neutral line, not as an error

**Status:** absorbed into [freemocap-ui/src/services/server/realtime-progress.test.ts](../../src/services/server/realtime-progress.test.ts),
2026-12-14 (PR: pending). It was accepted on 2026-12-10 (owner, Q332; confirmed on 2026-12-14).

## Decision

1. When `realtimeIndication` gives `stopped`, the app shows the neutral line "Stopped: the cameras changed" below the
   page. `src/components/common/OperationNotices.tsx` shows it. It has the role `status` and no error colour.
2. The line comes from the current server state only. It has no dismiss. It goes when the control leaves `stopped`.
3. `serverStateReceived` of the realtime slice does not put the stop text of a camera change into the realtime error.
   So no error banner and no red text shows it.
4. A failure of the pipeline and a refused start stay red.

This replaces the consequence "The banner still shows the stop text as an error toast" of
[ADR-C1H1](../../../decisions/entries/C1H1-a-stop-that-a-camera-change-caused-is-not-a-failure.md).

## Reason

A planned stop is not an error. The control was neutral, and the banner of the same stop was red.

## Evidence

- `e2e/realtime-processing-control.spec.ts`, first test: the line after a camera-change stop, no alert, and red for a
  failure.
