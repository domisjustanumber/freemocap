# PKC9 — The live preview draws through the shared tile; its texts are in the camera view

**Status:** absorbed into
[freemocap-ui/src/services/server/server-helpers/live-tiles.test.ts](../../src/services/server/server-helpers/live-tiles.test.ts),
[freemocap-ui/src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts](../../src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts),
[freemocap-ui/src/components/camera-views/camera-view.test.tsx](../../src/components/camera-views/camera-view.test.tsx),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner:
request of 2026-12-08, relayed by the coordinator; the readings are of the agent). Supersedes
[ADR-783D](783D-live-preview-draws-through-the-shared-tile.md).

## Decision

The owner's words: when the realtime pipeline runs, the statistics must be anchored to the preview window, not to
the video, with the size of the other overlay text. The camera label of a preview window must read "Cam 1", not
"Camera 1", as in the camera list.

Kept from [ADR-783D](783D-live-preview-draws-through-the-shared-tile.md), as there:

1. Each camera view (`CameraView.tsx`) makes a `Tile` of the player copy (`src/player/index.ts`) on its canvas,
   attaches it with `attachTile`, and closes it at unmount. The copy does not change.
2. For each image payload, `LiveTiles.present` (`src/services/server/server-helpers/live-tiles.ts`) calls
   `tile.update` for each attached camera with the JPEG view, `rotationCwDeg: 0` (the server sends upright images),
   and as `drawData` the overlay of the same frame. No worker.
3. `SkeletonOverlayRenderer.draw` draws in the draw callback of the tile, on the main thread, with the scale
   `info.width / image_width` and `info.height / image_height`. It has no canvas and draws no image. A frame with no
   observation draws no overlay. The skeleton toggle redraws each tile with its current image.
4. The tile draws none of its own texts (`label`, `rateText`, `cameraState` and `mark` are `null`).
5. "D:" counts the tile updates that resolve as `drawn`. The frame acknowledgement keeps `displayImageSizes` from
   the tile canvases. `tools/hardware-ui-entry.ts` measures the tile updates; `tools/hardware-ui.mjs` requires a
   drawn image of each camera. The worker pipeline files that
   [ADR-783D](783D-live-preview-draws-through-the-shared-tile.md) removed stay removed.

Changed:

6. The renderer draws no statistics box, in the live preview and in the playback of a take. `draw` returns the
   counts of the keypoints and landmarks that it drew.
7. The box of the camera view, at its bottom left, outside the zoom, holds the statistics on a line above the
   camera line: "N keypoints · N landmarks · frame N" (`overlayStatsText`). The font and the size are those of the
   camera line (10 px, `--font-mono`). The line shows while the tile draws an observation. It updates with the
   rates, one time each second, with no React render.
8. The playback of a take shows no statistics.
9. `cameraLabel` (`src/store/slices/cameras/cameras-types.ts`) gives "Cam <index>". The camera line of the live
   view ("Cam <index> - <camera id>") and the camera list use it.
10. The tile of a take shows the label that the player copy makes (`src/player/reader/manifest.ts`,
    "Camera <index> · <name>"). The change to "Cam" goes to skellycam first.

## Reason

- The callback of the tile draws in image pixels inside the transform and the clip of the image. A box drawn there
  scales with the image and covers it.
- The camera view already has a text box in view pixels, which a zoom or a letterbox does not move.

## Consequences

- The frame number of the statistics changes one time each second.
- `[NV]`: the real app with cameras.

## Evidence

- The evidence of [ADR-783D](783D-live-preview-draws-through-the-shared-tile.md) stays.
- `src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts`,
  `src/services/server/server-helpers/live-tiles.test.ts` and `src/components/camera-views/camera-view.test.tsx`.

## Open work

See [open-work.md](../open-work.md).
