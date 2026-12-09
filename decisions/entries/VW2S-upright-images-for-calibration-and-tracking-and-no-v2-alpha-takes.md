# VW2S — Upright images for calibration and tracking; no v2 alpha takes

**Status:** absorbed into
[current-work-plans/00-foundation/conventions.md#image-orientation](../../current-work-plans/00-foundation/conventions.md#image-orientation),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-04 (owner:
yes to both questions).

## Decision

1. **One orientation.** Calibration and tracking use upright images in the realtime path and in the post-hoc
   path. The post-hoc path applies the `display_rotation` of each camera when it reads a take.
2. **The take reader.** The public take reader of skellycam can give images in sensor orientation, with
   `display_rotation` given separately. freemocap applies the rotation.
3. **v2 alpha takes.** The take reader can refuse a v2 alpha take. freemocap removes its code that reads
   v2 alpha takes, and the tests that build such folders, when it moves to the take reader.
4. Items 1 and 3 are not built. They are built with the move to the take reader.

## Reason

- Today the realtime path is upright (`upright_bgr` in `freemocap/core/pipeline/realtime/frame_rings.py`, and
  `rotations_deg` to skellytracker). The post-hoc path uses the image as stored and ignores `display_rotation`.
  The intrinsics use the size of the stored file (`run_anipose_calibration.py`).
- So, for a rotated camera, a calibration from one path does not fit the keypoints of the other path. The
  result is wrong, with no error.
- The user sees upright images in the UI. skellytracker already takes a rotation with each frame.
- v2 alpha was not a stable release. No decision says that freemocap must keep it.

## Consequences

- A calibration that the post-hoc path made on a rotated camera before this change does not fit after it.
- Until the change is built, a rotated camera has two conventions. They do not mix today, because the
  realtime charuco cache is not used on a new take.

## Evidence

- Code reading on 2026-12-04 at commit `c7e56d73`. No run.
- `[NV]` How skellytracker places keypoints when a rotation is set.

## Open work

[open-work.md](../open-work.md).
