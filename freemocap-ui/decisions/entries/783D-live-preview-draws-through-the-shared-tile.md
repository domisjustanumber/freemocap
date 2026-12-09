# 783D — The live preview draws through the shared tile and its draw callback

**Status:** superseded by [PKC9](PKC9-live-preview-texts-anchored-to-the-camera-view.md), 2026-12-08 (owner's request,
relayed by the coordinator; PR: pending; was accepted, 2026-12-08 (owner: approved the preview port, phases 2 and 3 of
the player adoption, relayed by the coordinator)).

## Decision

1. Each camera view of the live preview draws its camera through the `Tile` of the copy of the skellycam player
   (`src/player/`, imported from its barrel `src/player/index.ts`). `CameraView.tsx` makes the `Tile` on its canvas,
   attaches it with `attachTile` of the server context, and closes it at unmount. The copy does not change.
2. `LiveTiles` of `src/services/server/server-helpers/live-tiles.ts` holds a map from camera id to tile. For each
   image payload, the frame loop of `ServerContextProvider.tsx` calls `present`. `present` reads the payload with
   `readImagePayload` and calls `tile.update` for each attached camera: the JPEG view, and as `drawData` the overlay
   of the same frame. The tile decodes with `ImageDecoder`; the newest update wins. No worker.
3. The overlays draw in the draw callback of the tile, on the main thread. `SkeletonOverlayRenderer.draw` draws on
   the context that the tile gives. It has no canvas of its own, draws no image and clears nothing. The scale is
   `info.width / image_width` and `info.height / image_height` of the observation. A frame with no observation draws
   no overlay. The skeleton visibility toggle redraws each tile with its current image.
4. The tile gets `rotationCwDeg: 0`. The server sends an upright JPEG, and the overlay points are in the same upright
   pixels (see Evidence).
5. The tile draws none of its own texts: `label`, `rateText`, `cameraState` and `mark` are `null`. The camera view
   keeps its own box with the camera name and the "D:" and "S:" rates. The overlay keeps its statistics box.
6. "D:" is the count of tile updates that resolve as `drawn`, for each camera. The frame acknowledgement keeps
   `displayImageSizes`, read from the tile canvases.
7. These files are removed: `canvas-manager.ts`, `offscreen-renderer.worker.ts`, `render-protocol.ts`,
   `scheduled-renderer.ts`, the folder `frame-processor/`, and in `image-overlay/` the files
   `overlay-renderer-factory.ts`, `charuco-overlay-renderer.ts` and `charuco-types.ts`. The Charuco renderer was dead
   code (the worker gave it `null`); Charuco points are detection layers of the skeleton renderer.
8. `tools/hardware-ui-entry.ts` measures the tile updates; `tools/hardware-ui.mjs` requires a drawn image of each
   camera.

## Reason

- The owner approved one tile for skellycam and freemocap ([ADR-42TW](../../../decisions/entries/42TW-freemocap-ui-takes-the-skellycam-player-as-a-checked-copy.md),
  items 6 and 7). The playback of a take already uses the tile
  ([ADR-BDY2](BDY2-new-recordings-open-in-the-shared-player-in-electron.md)).
- The main thread has time for the draw (see Evidence). A worker for each camera adds pixel copies and code.

## Consequences

- Payload copies for each camera and frame, before and after (JPEG bytes and decoded pixels):

  | Step | Before | After |
  |---|---|---|
  | JPEG: the codec copy of the `image` field (`cbor-codec.ts` of `@freemocap/client`) | 1 | 1 |
  | JPEG: into the decoder (`new Blob` before; `ImageDecoder` copies its `data` after) | 1 | 1 |
  | Pixels: `drawImage` to the decode canvas, `getImageData`, `createImageBitmap(ImageData)` | 3 | 0 |
  | Pixels: `drawImage` on the overlay canvas (only with an overlay) | 1 | 0 |
  | Pixels: the draw on the shown canvas (`drawImage` of the tile, at the canvas size) | 0 (a move) | 1 |
  | Total pixel copies, no overlay / with overlay | 3 / 4 | 1 / 1 |

- `ImageDecoder` exists only in a secure context. The Electron app and a page on `localhost` are secure contexts. A
  plain browser that opens the UI over `http` from another host shows no camera images.

## Evidence

- Draw cost: the skellycam benchmark T-PLAY-106 (8 tiles, 1080p JPEGs, the freemocap skeleton callback with its
  `drawData` for each frame), as the coordinator relayed it. The callback costs p95 0.1 to 0.2 ms for each call: 1.6 %
  of the main thread at 30 fps and 3.1 % at 60 fps. The limit is 50 % in total (skellycam ADR-0ZKW, B-3). This is one
  run on one Windows system. skellycam has no record of the run at `33162c1eb`, where its entry ADR-ASB7 is
  `proposed` and says "built and not run". Other systems: not verified `[NV]`.
- Upright JPEG: `encode_group_payload` of `freemocap/core/pipeline/realtime/frame_rings.py` decodes, turns and
  encodes again each image with a rotation. `upright_bgr` turns each frame before tracking. The overlay
  `image_size` is `(config.width, config.height)` of the camera config, which are the turned sizes
  (`live_image_sizes` of `_build_stream_context` in `freemocap/api/websocket/websocket_server.py`; the comment in
  `_calibrated_cameras_from` states the swap). Test:
  `freemocap/tests/test_capture_group.py::test_upright_image_goes_through_unchanged_and_a_turned_one_is_turned`.
- `src/services/server/server-helpers/live-tiles.test.ts`: one payload gives each camera tile its JPEG view (a view of
  the payload) and the overlay of the same frame. A real `Tile` with a 720 x 1280 upright image draws the point
  (360, 640) at scale 1. A toggle redraws with no new frame. A frame with no observation draws no old detection.
- `src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts`: one frame is 39 calls in one
  save/restore pair, with no `drawImage` and no `clearRect` (the worker renderer made the same calls plus those two).
- Headless Chromium on `http://localhost`, generated JPEG: the image and the point draw; the toggle removes the point.
  On `about:blank`, `ImageDecoder` is not defined.

## Alternatives rejected

- A worker for the draw: the measurement shows no need, and it adds copies.
- The `PreviewTiles` and camera-message path of skellycam: freemocap keeps its own transport and its combined frame
  message.
- The tile texts on: freemocap already shows the camera name, the rates and the frame number.

## Open work

See [open-work.md](../open-work.md).
