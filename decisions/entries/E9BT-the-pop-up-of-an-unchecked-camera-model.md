# E9BT — The pop-up of an unchecked camera model: the 409 is the trigger, "Not now", "Check now" and the held cameras

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#camera-safety](../../current-work-plans/02-pipeline/certification.md#camera-safety),
[current-work-plans/02-pipeline/certification.md#shared-certify-folders](../../current-work-plans/02-pipeline/certification.md#shared-certify-folders),
2026-12-15 (absorb at landing; PR: pending). It was accepted on 2026-12-15 (owner, D1 to D8 of the design review).

## Decision

This entry is the freemocap side of skellycam ADR-6M27 (the gate of an unchecked model). It changes item 4 of
[Camera safety](../../current-work-plans/02-pipeline/certification.md#camera-safety).

1. **The trigger is the 409 (D1).** freemocap sets `camera_group_manager.ask_unchecked = True` at startup. A camera
   open with an unchecked model gets 409 `camera-unchecked` with `models` (`device`, `product`, `name`,
   `camera_ids`). The UI does not ask the server for the unchecked models before it turns on cameras. Each path that
   opens a camera passes the gate: the apply route of skellycam and the realtime start of freemocap.
2. **No lock.** The pop-up is not a lock. The running check refuses the other starts, as before.
3. **"Not now".** The UI sends the same request again with `unchecked: "not-now"` and `not_now_models`. `unchecked`
   takes only `"not-now"`. The client never states that a model is checked. The tools and the e2e helpers send
   "Not now" (D8).
4. **"Check now" (D2).** It runs only the camera part (`only_cameras`) with the `cameras` labels of
   `unchecked_cameras`, and it writes no start-check record. With an open camera group it is refused (D4).
5. **The end of a check.** No turn-on after a cancel, a crash or a refusal (D3). A camera that hangs in any check
   with a camera part is held (D6): the ids that certify gives in `wedged_out`, else the cameras of the wedged
   labels. A run that stops badly also holds the cameras of the selected models.
6. **The mark (D5).** The certification button shows "camera not checked" while `unchecked_cameras` is not empty.
   The mark stays after "Not now".
7. **The device watcher.** The server lifespan starts skellycam's `DeviceNotifier` and stops it first at shutdown.

## Reason

- The 409 comes from the server that opens the cameras, so a client with an old state cannot skip the gate.
- A check that writes a record only for the cameras would change the lock of the start check.
- A turn-on after a crash can open a camera that a child process still holds.

## Consequences

- Until the installed skellycam has the gate, the realtime start, the camera part of a check and each state
  snapshot of freemocap fail.
- `INTERFACE_VERSION` of the shared server folder is 3.

## Alternatives rejected

- A check of the state by the client before each turn-on: the state can be old, and the request then opens an
  unchecked camera.
- `unchecked: "checked"` from the client: the server decides after `refresh_checked()`.
- A map from a label to one `camera_id` only: with two cameras of one model it can hold the healthy twin.

## Open work

See [open-work.md](../open-work.md).
