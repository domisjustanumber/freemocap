# SC19 — The charuco line says "inner corners"

**Status:** absorbed into
[freemocap-ui/src/services/server/server-helpers/live-tiles.test.ts](../../src/services/server/server-helpers/live-tiles.test.ts),
2026-12-10 (PR: pending). It was accepted on 2026-12-10 (owner: hand review of 2026-12-10).

## Decision

The owner's words: "yes, inner corners in the label".

The charuco line of a live tile ([ADR-6GRW](6GRW-charuco-line-on-a-live-tile.md) rule 2) says "inner corners" in
place of "corners": "Charuco 5x3 · 8 of 8 inner corners", and "Charuco · 3 inner corners" without a board. The other
rules of ADR-6GRW do not change.

## Reason

- The owner read "8 of 8 corners" on a 5x3 board as a wrong count, because the board has more square corners.
- The count is the inner corners, (`squares_x` - 1) x (`squares_y` - 1). These are the points that the calibration
  uses: skellytracker `charuco_board_definition.py` gives the same count and takes the points from OpenCV
  `getChessboardCorners()`.

## Alternatives rejected

- The count of all square corners: the calibration does not use the outer corners.
