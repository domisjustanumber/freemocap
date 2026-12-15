# 3MS7 — A wedged camera refuses the start check and the full benchmark

**Status:** superseded by [00N9](00N9-the-wedge-refusal-reads-skellycams-wedged-camera-ids.md), 2026-12-15 (PR: pending).
It was absorbed into
[current-work-plans/02-pipeline/certification.md#camera-safety](../../current-work-plans/02-pipeline/certification.md#camera-safety)
on 2026-12-14 and accepted on 2026-12-14 (owner: "B4 yes", relayed by the coordinator).

## Decision

This entry adds to [ADR-D5NG](D5NG-camera-safety-around-a-check.md) item 3. A wedged camera refuses the check
like a hung camera. The other items of ADR-D5NG stay.

1. The start check and the full benchmark refuse with 409 `camera-wedged` and `camera_ids` while a camera has a
   failure code of skellycam's `WEDGE_CODES` (`stalled`, `hung`, `device-removed`, `process-ended`). The refusal
   comes after the `camera-not-responding` refusal and before `quick_checks.start`. In the full benchmark, the
   `downloads-changed` refusal stays first.
2. freemocap reads only public data of skellycam, in `_wedged_cameras` of `freemocap/certify_values.py`:
   - `closed_failures` of the camera group manager (`camera_id -> (state, failure)`);
   - the cameras of the open groups in `to_state_dict()`, with the state `failed` or `dead`.
   freemocap does not read `removed_failed` or `removed_statuses`. It never changes a failure or a status.
3. The shared folder gets the value through the new field `CertifyApp.wedged_cameras`:
   `{camera_id: (name, code)}`. `INTERFACE_VERSION` becomes 2.
4. The text names each camera by its name, never by its `camera_id`: "Camera Kiyo Pro (stalled) stopped sending
   images. Replug it, turn it on again, then start the check." A camera with no known name is "a camera". The name
   of a camera of a closed group comes from `FreemocapApplication.camera_names`. `to_state_dict()` of the app fills
   it from the configs of the open groups.
5. This is a stop-gap until skellycam gives `wedged_camera_ids()`. Then freemocap reads that function, and the
   `camera_names` map goes. Two `shortcut:` comments mark the stop-gap.

## Reason

- A camera that stalled, then closed, is not in `hung_camera_ids`, and no group holds the check. The check's
  detection then opens the wedged camera again.
- skellycam says that `closed_failures` is the 11.3 memory of its `specs/windows-capture.md`, and that it is safe to
  read as a stop-gap. `removed_failed` and `removed_statuses` are internal and change with the unselect rules.
- On Windows the `camera_id` is a hash of the device link. The person knows only the name.

## Consequences

- A camera that failed and was then unselected is not in `to_state_dict()`. While its group is listed, the hold of
  that group refuses the check with `pipelines-running`, not `camera-wedged`. After the Close, `closed_failures`
  holds it, and the refusal is `camera-wedged`. Safety is the same.
- The name memory fills only while the server makes `app_state` messages (a connected UI). Without it the text says
  "a camera".
- The UI shows the `message` of the 409. It needs no change.

## Alternatives rejected

- **Read `removed_failed` and `removed_statuses` too.** skellycam asks freemocap not to read them.
- **Give the check `cameras=` without the wedged camera.** The detection of the check activates each camera before
  the filter, and `cameras=` takes certify labels, which only the check's own detection knows.

## Open work

[open-work.md](../open-work.md)
