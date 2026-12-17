# H19E — The statistics line of a live camera view has no landmark count

**Status:** absorbed into
[freemocap-ui/src/services/server/server-helpers/live-tiles.test.ts](../../src/services/server/server-helpers/live-tiles.test.ts),
[freemocap-ui/src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts](../../src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts),
[freemocap-ui/src/components/camera-tiles/camera-tile-text.test.tsx](../../src/components/camera-tiles/camera-tile-text.test.tsx),
2026-12-15 (PR: pending). It was accepted on 2026-12-15 (owner: decision of 2026-12-15 after the camera runs of
2026-12-14, relayed by the coordinator).

## Decision

The owner decided that the label "N landmarks" of the live preview can go.

1. The statistics line of a live camera view is "N keypoints · frame N" (`overlayStatsText`,
   `src/services/server/server-helpers/live-tiles.ts`). This changes rule 7 of
   [ADR-PKC9](PKC9-live-preview-texts-anchored-to-the-camera-view.md). The other rules of that entry stay.
2. `SkeletonOverlayRenderer.draw` returns the count of the keypoints and the charuco corners only. It does not count
   the landmarks. It still draws the landmark layers.
3. The server messages do not change.

## Reason

- In the real-time preview the count was "0 landmarks" in each frame of the camera runs of 2026-12-14. It gave no
  information and made the line longer.

## Consequences

- The consequence of [ADR-6GRW](6GRW-charuco-line-on-a-live-tile.md) about the reprojected board landmarks in
  "N landmarks" no longer applies.
