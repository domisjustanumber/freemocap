# CK2N — A longer wait for the cancel of a camera check

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#camera-safety](../../current-work-plans/02-pipeline/certification.md#camera-safety),
2026-12-16 (PR: pending). It was accepted on 2026-12-16 (the owner chose the cancel of skellycam and its 14 s grace in
the skellycam session; the number follows from them).

## Decision

1. `CAMERA_CANCEL_GRACE_SECONDS` in `freemocap/certify_app/quick_check.py` is 53 s + 14.5 s for each camera, sized
   for 8 cameras: 169 s. It was 38 s + 14.5 s for each camera: 154 s.
2. The wait of the worker join, the wait of the server end and `camera_close_seconds` of `POST /shutdown` take this
   constant, as before.
3. freemocap gets this wait before it takes the skellycam version with the new cancel.

This changes only the number in [ADR-7RFY](7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) item 10.

## Reason

- skellycam changes the cancel of a check: the running check ends first, then the cameras close normally. Its longest
  time is 52.5 s + 14.5 s for each camera: 0.5 s until the cancel is seen, 23 s for the running check, 5 s + 8 s for
  each camera for the close, 5 s + 14 s + 5 s for the exit, the grace and the kill, and 6.5 s for each camera for the
  re-check. For 8 cameras this is 168.5 s.
- After the wait, freemocap kills the process tree. A kill before the end of skellycam loses the restore of the camera
  controls.

## Consequences

- A person who closes the app during a camera check that hangs can wait 15 s longer. A normal cancel takes a few
  seconds.
- A longer wait does no harm with the skellycam version of today.
- `[NV]`: the longest time with real cameras. The numbers are the limits that the skellycam session gave.
