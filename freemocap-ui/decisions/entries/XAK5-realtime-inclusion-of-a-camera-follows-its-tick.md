# XAK5 — The realtime inclusion of a camera follows its tick

**Status:** absorbed into
[freemocap-ui/src/store/slices/cameras/camera-control-requests.test.ts](../../src/store/slices/cameras/camera-control-requests.test.ts),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner:
request of 2026-12-08, relayed by the coordinator; the reading of a new tick is of the agent).

## Decision

The owner's words: the realtime inclusion icon of a camera that cannot be selected must be off. An untick must also
turn off the inclusion.

1. The inclusion of a camera is `isRealtimeIncluded` (`src/store/slices/cameras/cameras-selectors.ts`): `selected`
   and `realtimeEnabled`. The icon of the camera row shows it. `realtimeCameraIds` of `applyRealtimePipeline` names
   only the cameras that it includes.
2. `realtimeEnabled` is the choice of the user, and it is kept through an untick. An untick shows the icon off and
   removes the camera from the request. A tick shows the kept choice again: on by default, off when the user turned
   it off before.
3. `cameraRealtimeToggled` changes only a ticked camera. The icon of a camera that is not ticked cannot be clicked.
4. A camera that cannot be selected is a camera that skellycam marks `virtual`: its check box is disabled, and the
   reducer refuses its tick. Its icon is always off. A recording disables each check box for a time only. A failed
   camera can be ticked.
5. Saved settings from before this change, with `realtimeEnabled` on for a camera that is not ticked, load with the
   icon off and the camera out of the request.

## Reason

- The icon then always agrees with the request: a camera that is not ticked never shows the inclusion on.
- The kept choice keeps the rule of `checkRetickKeepsRealtime` (`camera-control-requests.test.ts`): a deliberate
  off stays off through an untick and a tick.
- Rejected: an untick sets the choice to off. Then a tick shows off, and after an untick and a tick of each camera,
  the request sends `null` and the server uses each camera of the group.

## Consequences

- When the user turns off the inclusion of each ticked camera, the request still sends `null`, and the server uses
  each camera (`realtime-thunks.ts`). This is not changed here.
- `[NV]`: the real app with cameras.

## Evidence

- `src/store/slices/cameras/camera-control-requests.test.ts`: `checkInclusionFollowsTick`.

## Open work

See [open-work.md](../open-work.md).
