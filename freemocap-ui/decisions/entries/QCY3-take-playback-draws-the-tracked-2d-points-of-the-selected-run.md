# QCY3 — The playback of a take draws the tracked 2D points of the selected run on each tile

**Status:** absorbed into
[freemocap-ui/src/components/playback/tests/unit/tracked-points.test.ts](../../src/components/playback/tests/unit/tracked-points.test.ts),
[freemocap-ui/src/components/playback/tests/unit/playback-main.test.tsx](../../src/components/playback/tests/unit/playback-main.test.tsx),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner:
decisions Q160 to Q166, relayed by the coordinator).

## Decision

1. In the playback of a take, each camera tile draws the tracked 2D points of a tracking run and the lines between
   them (Q160). It draws no Charuco corners, no projected 3D points and no boxes. The renderer is the renderer of the
   live preview (`SkeletonOverlayRenderer`), in the draw callback of the shared tile
   ([ADR-PKC9](PKC9-live-preview-texts-anchored-to-the-camera-view.md)). The tile shows no statistics.
2. The tiles show the points of the run that the 3D viewport shows (Q161). `RecordingPlaybackProvider` gives
   `onTrackedPoints` the 2D channels of its selected run. A run change (`selectRun`), a new manifest revision and a
   reload replace the points. While the data loads, the value is `null`. The tiles have no run choice of their own.
3. The playback settings of a take have one new switch, "Show tracked points", on by default (Q162). It only hides or
   shows the points. "Show frame overlays" keeps its job in a take: the tile label. Only `useTakeController` sets the
   optional `showTrackedPoints`. The points do not need the 3D view. `PlaybackMain` keeps the provider and the tile
   grid at one place in the tree, so a 3D view change keeps the data, the run choice, the play state and the tiles.
   The provider loads a new manifest only while the 3D view or the switch is on (`loadsForTrackedPoints`).
4. A tile keys the points on the row of the image that it shows: `info.row` of the draw callback (Q163). It does not
   use the frame of the controls. The row goes through the `frame_numbers` of the channel, never the array index. A
   row with no frame number draws no points.
5. A take with no tracking run, or a selected run with no 2D points, draws no points and shows no message (Q164). The
   switch then has no effect. The tiles do not use the base run.
6. The `<video>` player for other recordings (`SyncedVideoPlayer`, `usePlaybackController`) does not change (Q165).
7. A tile finds its channels with no guess (Q166): the file name of the camera of the player (`CameraState.name`,
   `synchronized_videos/<file>`), then the item of `run.media` with that `video_filename`, then its
   `timeline.source` `camera:<id>`, then each `OVERLAY_2D` channel with `reference_frame` `camera:<id>:image`. A tile
   with no match draws no points. The saved point names lose their stage prefix up to the first `.`
   (`body.body/nose` gives `body/nose`), so the `tracker_connections` of the models of the run name them.
8. A point of low visibility draws as in the live preview: the renderer draws each point with a finite x and y and
   does not read `visibility`. A point that was not detected has null x and y, and it does not draw.
9. Data route: there is no new server route. The playback data worker
   (`src/services/recording/playback-parquet.worker.ts`) downloads the Parquet one time for each manifest revision,
   as before. It decodes the scene channels and the `OVERLAY_2D` channels in one `decodeRecordingParquet` call of
   `@freemocap/client` (no package change). The scene channels go to the 3D viewport with no change, the 2D values as
   `Float32Array`. When that decode fails, the worker decodes the scene channels only.
10. Rotation: the saved 2D values are pixels of the stored frame, before `display_rotation` (`../skellyspecs`
    `recording-files/SPEC.md` SFF-829). The tile turns the stored image clockwise by `CameraState.rotation` and calls
    the draw callback in upright pixels. `turnToUpright` (`src/components/playback/tracked-points.ts`) turns the
    points the same way. With `W` and `H` the upright width and height: 90 gives `x' = W - y`,
    `y' = x`; 180 gives `x' = W - x`, `y' = H - y`; 270 gives `x' = y`, `y' = H - x`.
11. Accepted limits: a tile, with its points, can show the row one later than the 3D viewport and the frame label of
    the controls ([ADR-BDY2](BDY2-new-recordings-open-in-the-shared-player-in-electron.md) item 8). skellycam
    ADR-JHK0 is accepted and not built. The whole Parquet loads for a long take, as for the 3D data.

## Reason

- The owner decided Q160 to Q166 on 2026-12-08.
- The row of the shown image is the only frame that belongs to the image.
- A match through the video file name works for a run made before and after the camera identity repair.

## Consequences

- Memory: the 2D values are Float32: 137 points, 3 cameras, 30 fps give about 9 MB for each minute and run. The
  worker decodes them as Float64 first.
- The draw callback does a lookup, a copy with the rotation into a reused array, and the renderer call.
- With the 3D view hidden, the provider keeps its data and samples it at each frame, with no draw.

## Evidence

- One processed take on one Windows system (3 cameras, 1280 x 720, 303 frames, two runs with 2D points only), read
  in node with `decodeRecordingParquet` and `trackedPointsReader`: each camera file matches one `OVERLAY_2D` channel
  in each run, with 137 names and the frame numbers 0 to 302. 303 of 303 rows of each tile have points. All 130
  `tracker_connections` name points after the prefix strip. The reader takes 0.6 to 1.9 µs for each row.
- `src/components/playback/tests/unit/tracked-points.test.ts`: the match and a no-match, the prefix strip, the row
  lookup, the rotation for 0, 90, 180 and 270, a point that was not detected, the draw of `info.row` with a real
  `Tile`, the switch, a run change, the load rule. `playback-main.test.tsx`: the tree of both layouts.
- Not verified `[NV]`: the overlay in the real app; a turned take (none exists).

## Alternatives rejected

- A second download or a new server route: the file that the 3D view downloads has the 2D points.
- A match by camera id or by camera order: the camera identity changed between runs; the file name does not.

## Open work

See [open-work.md](../open-work.md).
