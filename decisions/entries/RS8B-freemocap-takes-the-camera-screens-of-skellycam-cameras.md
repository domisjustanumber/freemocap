# RS8B — FreeMoCap takes the camera screens of `@skellycam/cameras`

**Status:** accepted, 2026-12-16 (owner: items 4 and 6 of
[ADR-9KFC](9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md) and the brief of the switch). It stays
accepted until the three package parts of [open-work.md](../open-work.md) land. Supersedes
[ADR-SF47](SF47-no-camera-pause.md), [ADR-R5WP](R5WP-camera-rows-follow-the-skellycam-ui.md),
[ADR-PKC9](../../freemocap-ui/decisions/entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md) and
[ADR-XAK5](../../freemocap-ui/decisions/entries/XAK5-realtime-inclusion-of-a-camera-follows-its-tick.md).

## Decision

1. **Package.** freemocap-ui takes the camera list, the camera settings, the tile grid, the pause and the gate of an
   unchecked camera model from `@skellycam/cameras`. `src/store/cameras-host.tsx` is the host. The store mounts the
   reducer of the package at `cameras`. The old copy is deleted. The cameras section of the side panel detects when
   the server is connected and the list is empty, after a camera check ends
   ([ADR-D5NG](D5NG-camera-safety-around-a-check.md)). In SkellyCam, `CamerasViewSettingsOverlay` does this
   detect, and FreeMoCap does not mount it.
2. **Pause (changes item 1 of ADR-SF47).** The camera list has the display-only pause of the package. A pause stops
   only the draw of the camera tiles. The cameras, the recording, the realtime pipeline and the 3D viewport go on.
   The UI acknowledges each frame during a pause, and a resume shows the newest frame. The server state and the client
   contract have no pause field. There is no pause menu entry and no shortcut. Items 2, 3 and 4 of ADR-SF47 stay.
3. **Rescan counts.** `app_state` carries `device_changes` and `detected_changes` of skellycam, so that the package
   detects again after a plug-in. Each message stays self-contained.
4. **Realtime inclusion (keeps ADR-XAK5).** FreeMoCap keeps the choice in the slice `realtimeCameras`, stored at
   `freemocap:cameras.realtimeEnabled`. A camera is in the realtime request only when it is ticked, not virtual and
   not turned off. An untick keeps the choice. `cameraRealtimeToggled` changes only a ticked camera. "Reset all" and
   "Reset" of a camera clear the choice. The header comment of `src/store/cameras-host.test.ts` states these rules.
5. **Saved settings.** The package reads the key `freemocap-camera-settings`. One time, the UI moves each
   `realtimeEnabled` into the new key, then removes `realtimeEnabled` and `settingsVersion` from the entries. The
   conversion leaves text that does not parse as it is.
6. **Tile texts (changes items 1, 4, 9 and 10 of ADR-PKC9).** The tile of the package draws the image and no label.
   Its bottom-left slot holds `CameraTileText.tsx`: the charuco line, the statistics line and
   the label of the camera list, "Cam N · <name>" (`shortCameraLabel`), with "D:". A long name ends with an ellipsis.
   Items 2, 3, 5, 6, 7 and 8 of ADR-PKC9 stay.
7. **Camera rows (changes ADR-R5WP).** The rows, the failures, the warnings, the untick, the retry and the virtual
   camera follow the package. Item 9 of ADR-R5WP stays (`freemocap/tests/test_realtime_lifecycle.py`).
8. **Apply limit.** The host ends an apply that gets no answer in 120 s, with the text "The cameras gave no answer in
   120 s. Close the cameras, then connect them again." A correct apply of skellycam can wait for a detection, the
   process starts, 30 s for the open answers and 30 s for the warm-up (`PARENT_WAIT_LIMIT_S`). The old limits of 3 s
   and 15 s could end a correct slow open. The 60 s limit was only for "Recommend".
9. **Removed.** The auto-apply switch, "Recommend", "Clear saved settings" (the package has "Reset all" and "Reset"),
   the frame rate of each camera (the package has one rate for the group) and the custom resolution.

## Reason

- One copy of the camera screens ([ADR-9KFC](9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md)).
- A display-only pause needs no server route. The reason of ADR-SF47, a pause that failed, is gone.

## Consequences

- A detect error shows only the HTTP status: the server text and its code are lost.
- The detect of the package removes stored settings that do not parse, as the old copy did.
- The virtual-camera setting, the realtime switch of a row and the zoom of a live tile wait for the package.
- The label of the "Update Cameras" and "Connect Cameras" buttons is white on white: `.primary>p` of `@skellycam/style`
  sets `--color-text-primary`, and no style defines `text-black`.
- The host types ask for camera group fields that FreeMoCap does not send (`take_state`, `ended_take_summary`,
  `ring_generation`). `store.ts` and `cameras-host.tsx` cast the groups. The package can ask only for `id`, `configs`,
  `cameras`, `alive` and `recording_in_progress`.

## Evidence

- On 2026-12-16, Windows 11, Node 26, with no camera and no real server: `npx tsc --noEmit` gave 0 errors.
  `npm test` in `freemocap-ui` gave 319 passed, 0 failed and 1 skipped, then 10 and 56 passed. `npm run e2e` gave 121
  passed and 1 skipped, without `example.spec.ts`, which starts a server that detects the real cameras. The harness gave
  4 passed; the streaming baseline changed by the new camera list and was made again. The fast suite (pytest 8) gave
  2237 passed and 3 skipped. `tools/check_ui_style.py --all` passed. A Playwright run of the app with three fake
  cameras showed the list, the settings box, the tile texts, a failed tile, the pause and a detect error.

## Alternatives rejected

- **Keep the FreeMoCap frame rate of each camera.** It needs a fork of the package rows.

## Open work

See [open-work.md](../open-work.md).
