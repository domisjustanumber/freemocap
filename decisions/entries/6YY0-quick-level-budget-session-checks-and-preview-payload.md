# 6YY0 — Level quick: the time budget, the session checks and the preview payload check

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#levels-and-run-order](../../current-work-plans/02-pipeline/certification.md#levels-and-run-order),
[current-work-plans/02-pipeline/certification.md#start-check](../../current-work-plans/02-pipeline/certification.md#start-check),
[current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap](../../current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap),
[current-work-plans/02-pipeline/certification.md#camera-safety](../../current-work-plans/02-pipeline/certification.md#camera-safety),
[current-work-plans/02-pipeline/certification.md#test-media](../../current-work-plans/02-pipeline/certification.md#test-media),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-02 (owner: yes to "a new quick-level
check `preview-payload` that runs the real payload builder on the stand-in frames, upright and rotated, records ms and
bytes per frame set, is record-only, and gives a notice above one frame period at 30 fps").

## Decision

This entry supersedes [ADR-WKC0](WKC0-quick-level-budget-and-session-checks.md). Item 3 is changed. Item 9 is new.
The other items are the rules of WKC0 that stay.

1. **Level quick.** freemocap follows the level quick of skellycertify (skellycertify
   [ADR-M8J1](https://github.com/domisjustanumber/skellycertify/blob/0cd5e8c2a8c2f6ee8b3262f0426033c7b1d5a72e/decisions/entries/M8J1-quick-and-full-levels-defined.md)).
   The whole quick run takes no more than 2 minutes for all packages together. It downloads nothing. It must show
   that a recording, a realtime session and a post-hoc session can each start and run, where a package has them.
2. **Shares.** The quick shares are skellycam 30 s, skellytracker 65 s and freemocap 25 s
   (`QUICK_BUDGET_SECONDS` in `freemocap/certification.py`). skellytracker sets its share in its own repository.
   freemocap does not pass or assume the share of skellytracker. The "up to about N seconds" of the UI is the sum
   of the plans.
3. **The quick checks of freemocap.** freemocap has nine quick checks, in this order: `build-identity`,
   `spawn-child`, `bundle-imports`, `data-folder`, `posthoc-session`, `realtime-session`, `preview-payload`,
   `install-facts` and `blender`. The module docstring of `freemocap/certification.py` gives the pass rule, the
   numbers and the reason codes of each check.
4. **Session checks.** `posthoc-session` and `realtime-session` run the sessions of freemocap in its own processes
   on the bundled frames of skellytracker (`certify_frames`). The two run one after the other. With no model files
   a session check is `not-run` with `models-missing`. `over-budget` and `test-media-missing` also give `not-run`.
   A `not-run` session check never fails the start check.
5. **Realtime in a fresh copy.** `realtime-session` runs in a fresh copy of the app, started only for the check,
   with the bundled frames fed through a stand-in camera group
   (`freemocap/system/certify/stand_in_cameras.py`). The copy starts with `--certify-realtime`, which `run_main` of
   `freemocap/__main__.py` reads before a server starts. The copy starts no HTTP server, opens no port and no
   camera, starts no Electron and reads no app settings. The guard of `PubSubTopicManager.create` stays. The check
   starts only when `REALTIME_SECONDS` fits in what is left of the budget.
6. **Pairs.** The quick part of skellytracker checks only the pairs with no reviewed pass in its bundled evidence.
7. **Test images.** The test images are bundled in skellytracker. They can also be in the shared test media
   folder ([ADR-WP3Z](WP3Z-shared-test-media-folder.md)).
8. **skellycam's quick part.** With no camera plugged in, its camera rows read "not checked". Nothing fails, and
   the app opens. A camera counts as checked for each model (USB vendor id and product id) on this system. An
   unchecked camera is checked when the user first asks the app to open it: a pop-up and a lock as for the start
   check, about 30 s, and then the cameras start. A camera that is only plugged in starts no check.
9. **Preview payload.** `preview-payload` runs the preview payload builder of the app (`encode_group_payload` in
   `freemocap/core/pipeline/realtime/frame_rings.py`) on `PREVIEW_FRAMES` (10) frame sets of the stand-in camera
   group, read from its ring. It runs two cases: `upright` (the JPEG goes through) and `rotated` (90 degrees: decode,
   turn, encode). For each case it records the median and the maximum of the ms and of the bytes of one frame set.
   It is `record-only` and never fails the system. A median above `PREVIEW_LIMIT_MS` (33.33 ms, one frame period
   at 30 fps) gives the reason `over-frame-period`. It gives no projection to other camera counts. It starts only
   when `PREVIEW_SECONDS` (2) fits in what is left of the budget.

## Reason

- A user must be able to run the level quick at each start, with no wait and no download.
- The two session checks need 25 s for freemocap ([ADR-1S0R](1S0R-quick-level-run-times-evidence.md)).
- `PubSubTopicManager.create` refuses a child process. A fresh copy is a main process.
- A missing model file is a gap of the install, not a failure of the system.
- The preview image stays at capture size (owner, 2026-12-02). The check records the cost of that choice on each
  system. The owner sets no pass rule yet, so the check is `record-only`.

## Consequences

- The fresh copy is not tested in a frozen build. [open-work.md](../open-work.md) lists it.
- The stand-in camera group sets the internals of a skellycam `CameraGroup`.
- The stand-in group has one camera, so a frame set of `preview-payload` is one frame.

## Alternatives rejected

- **Run the realtime session in the certify child.** `PubSubTopicManager.create` refuses it.
- **A `notices` item for a slow build.** A notice tells the person what to do. A slow build needs no action.

## Open work

[open-work.md](../open-work.md)
