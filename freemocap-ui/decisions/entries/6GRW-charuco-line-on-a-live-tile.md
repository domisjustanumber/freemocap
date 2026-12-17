# 6GRW — A charuco line on a live tile in real-time mode

**Status:** absorbed into
[freemocap-ui/src/services/server/server-helpers/live-tiles.test.ts](../../src/services/server/server-helpers/live-tiles.test.ts),
[freemocap-ui/src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts](../../src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts),
[freemocap-ui/src/components/camera-tiles/camera-tile-text.test.tsx](../../src/components/camera-tiles/camera-tile-text.test.tsx),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (owner: hand test of 2026-12-09, relayed by the coordinator;
rules 3 to 5 are readings of the agent).

## Decision

The owner's words: "When in realtime mode, I want another line of stats above the existing ons to show: Charuco
detected / What board size / Visible corner count / Bonus: If the board is deemed as moving or still". After that, the
owner agreed to the text and the place of rules 1 and 2.

1. The box of a live camera view (`src/components/camera-views/CameraView.tsx`) has a charuco line above the
   statistics line of [ADR-PKC9](PKC9-live-preview-texts-anchored-to-the-camera-view.md) rule 7, with the same font
   and size. It updates with the statistics, one time each second, with no React render.
2. The text is "Charuco 5x3 · 8 of 8 corners" when the board is seen and "Charuco 5x3 · not seen" when no corner is
   seen (`charucoStatsText`, `src/services/server/server-helpers/live-tiles.ts`). "5x3" is `squares_x` x `squares_y`.
   The total is the count of inner corners, (`squares_x` - 1) x (`squares_y` - 1).
3. The line shows while the tile draws a block of the charuco detector: an `OVERLAY_2D` detection layer with the
   tracker id `charuco`. The server sends this block only while the real-time pipeline runs with charuco tracking on.
   The line hides with the overlay toggle, as the statistics line does.
4. The UI counts the seen corners from that block: the "CharucoCorner-<n>" rows with a finite x and y. The
   "ArucoMarkerCorner-..." rows are marker corners and do not count. The board is `charuco_board` of the applied
   real-time config (`pipelineConfig.camera_node_config`, from `resolved_config` of the apply). Without a board (a page
   that opened while the pipeline already ran), the text has no size and no total: "Charuco · 3 corners".
5. The points of the charuco block do not count in "N keypoints" of the statistics line. That number is for the
   skeleton. `SkeletonOverlayRenderer.draw` returns them as `charucoCorners`.

"Moving or still" is not built. It is in [open-work.md](../open-work.md).

## Reason

- The frame message already holds the charuco block of each camera, with a row for each board point and NaN for a
  point that is not seen. The UI needs no new server field.
- The UI sends the board in the apply request, and the server returns it in `resolved_config`.
- The board rows include the marker corners, so the row count is not the count of inner corners.

## Consequences

- The reprojected landmarks of the board model, when the server sends them, still count in "N landmarks".
- `[NV]`: the line in the real app with a real board.

## Alternatives rejected

- A new server field for the board size or the corner count: the UI already has both.
- The total from the row count of the block: it includes the marker corners.

## Open work

See [open-work.md](../open-work.md).
