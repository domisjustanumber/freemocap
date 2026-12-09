# SF47 — freemocap has no camera pause

**Status:** absorbed into [AGENTS.md#4-project-rules](../../AGENTS.md#4-project-rules), 2026-12-09 (the owner asked
for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-02 (owner: yes to "Should I remove
pause from freemocap now").

## Decision

1. **No pause.** freemocap has no camera pause. The UI has no pause button, no Shift+Space shortcut and no
   "Pause/Unpause" menu entry. The server state and the client contract have no `paused` field. The client has no
   pause operation.
2. **Viewport.** The 3D viewport has no "hold the picture while the cameras are paused" path.
3. **Tools.** The hardware validation suite has no pause case.
4. **Not changed.** The play and pause of a recording in the playback page, the pause of the log and of the metrics
   views, and the pause of the realtime calibration stay.
5. **Later.** A freeze of the display only, as skellycam ADR-V8RS describes pause, can come back as a new feature.
   It needs a new decision of the owner.

## Reason

- The new skellycam has no pause route. The pause button of freemocap failed.
- A control that fails is worse than no control.

## Consequences

- A user stops the frames of a camera with an untick of the camera, or with a close of the cameras.
- `contracts/openapi.json` of `packages/freemocap-client` lost only the pause path and `CameraPauseState`. A full
  refresh of that file from the app is open work.

## Evidence

- On 2026-12-02: `npx tsc --noEmit` passed in `freemocap-ui`. `npm test` in `freemocap-ui` gave 246 passed and 1
  skipped, then 10 of 10 and 46 of 46. `npm test` in `packages/freemocap-client` gave 147 of 147, and its coverage
  check verified 84 bindings. The fast suite (pytest 8) gave 1824 passed, 20 skipped and 1 failed. The failure was
  `test_pipeline_timing.py::test_maybe_flush_publishes_and_clears`, a timing race of a queue. It passed 3 times
  alone.

## Alternatives rejected

- **Keep the button as a freeze of the display only.** It is a new feature. The owner chose the removal first.

## Not repeated

- Do not remove the play and pause of the playback page with the camera pause. They share only the word.
