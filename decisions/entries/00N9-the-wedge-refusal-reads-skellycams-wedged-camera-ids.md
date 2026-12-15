# 00N9 — The wedge refusal reads skellycam's `wedged_camera_ids()`

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#camera-safety](../../current-work-plans/02-pipeline/certification.md#camera-safety),
2026-12-15 (absorbed at landing; PR: pending). It was accepted on 2026-12-15 (owner approved the swap as part of the
B4 design, relayed by the coordinator).

## Decision

This entry supersedes [ADR-3MS7](3MS7-a-wedged-camera-refuses-the-check.md). It changes items 1, 2, 4 and 5 of
ADR-3MS7. Item 3 stays. [Camera safety](../../current-work-plans/02-pipeline/certification.md#camera-safety) item 2
states it.

1. A camera is wedged when skellycam's `CameraGroupManager.wedged_camera_ids()` lists it. That function lists each
   camera whose failure blocks (11.3 of skellycam's `specs/windows-capture.md`): a code of `WEDGE_CODES` (`stalled`,
   `hung`, `device-removed`, `process-ended`) or of `CUT_CODES` (`camera-close-cut`, `not-killed`). The refusal, its
   409 `camera-wedged`, its `camera_ids` and its order stay as in ADR-3MS7 item 1.
2. `_wedged_cameras` of `freemocap/certify_values.py` reads only `wedged_camera_ids()`. It does not read
   `closed_failures`, `to_state_dict()` or `WEDGE_CODES`. It changes nothing.
3. The name of a camera is the name that `wedged_camera_ids()` gives. When that name is empty, the name is the name in
   `FreemocapApplication.camera_names`, else "". A name equal to the default name `Camera-<camera_id>` is "", because
   it holds the `camera_id`. `camera_names` stays for this fallback. The texts stay as in ADR-3MS7 item 4.
4. The text shows the code as skellycam gives it. When a wedged camera has a code of `CUT_CODES`, the refusal names
   only those cameras and says: "The <check> cannot start: camera <name> (<code>) could not be closed. Restart the
   computer, then start the <check> again." Else the text stays as in ADR-3MS7 item 4. `CLOSE_FAILED_CODES` of
   `freemocap/certify_app/quick_check_router.py` is a copy of `CUT_CODES`. The camera table of the UI gives the
   owner's text for `camera-close-cut` and `not-killed` (owner, 2026-12-15).

## Reason

- skellycam owns the rule that tells which failure blocks. freemocap reads the result and does not copy the rule.
- The function also reads the failed, dead and unselected cameras of an open group. A camera that failed and was then
  unselected now refuses the check with `camera-wedged`, not with `pipelines-running`.
- A camera that a close cut, or whose process still runs, is also not safe for the check's detection to open again.
- skellycam gives an empty name when the config has the default name and no detection named the camera. freemocap can
  know the name from a group that it opened before.

## Consequences

- `test_skellycams_manager_still_gives_the_camera_values_that_refuse_the_check` in
  `freemocap/tests/test_start_check.py` calls `wedged_camera_ids()` on the real skellycam class. A change of the
  function name or of its shape fails that test, not the product.
- A replug does not free a camera whose process cannot be closed or killed. A restart of the computer does.
- `test_skellycams_manager_still_gives_the_camera_values_that_refuse_the_check` also fails when `CLOSE_FAILED_CODES`
  is not equal to skellycam's `CUT_CODES`. The shared folder cannot import skellycam's constant, so it keeps a copy.

## Evidence

- Code: `wedged_camera_ids()` of skellycam at
  [`camera_group_manager.py`](https://github.com/domisjustanumber/skellycam/blob/1a82d5eac5462506b78f9eadeef1f9747b2055a1/skellycam/core/camera_group/camera_group_manager.py#L613-L635)
  and `blocks()` at
  [`failure_codes.py`](https://github.com/domisjustanumber/skellycam/blob/1a82d5eac5462506b78f9eadeef1f9747b2055a1/skellycam/core/camera/capture/failure_codes.py#L16-L26).

## Alternatives rejected

- **Keep only the codes of `WEDGE_CODES`.** freemocap then keeps a copy of a skellycam rule, and the check can open a
  camera that skellycam keeps closed.
- **Remove `camera_names` (ADR-3MS7 item 5).** skellycam does not know the name of a camera with the default name that
  no detection named. Without the fallback, more texts say "a camera".
