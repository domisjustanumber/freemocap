# RS8B — FreeMoCap takes the camera screens of `@skellycam/cameras`

**Status:** accepted, 2026-12-16 (owner: items 4 and 6 of
[ADR-9KFC](9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md) and the brief of the switch). It stays
accepted: no absorb document states items 1, 3 and 5 to 12 in full. Supersedes
[ADR-SF47](SF47-no-camera-pause.md), [ADR-R5WP](R5WP-camera-rows-follow-the-skellycam-ui.md),
[ADR-PKC9](../../freemocap-ui/decisions/entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md) and
[ADR-XAK5](../../freemocap-ui/decisions/entries/XAK5-realtime-inclusion-of-a-camera-follows-its-tick.md).

## Decision

1. **Package.** freemocap-ui takes the camera list, the camera settings, the tile grid, the pause, the zoom of a live
   tile and the gate of an unchecked camera model from `@skellycam/cameras`. `src/store/cameras-host.tsx` is the host.
   The store mounts the reducer of the package at `cameras`. The cameras section of the side panel detects when the
   server is connected and the list is empty, after a camera check ends
   ([ADR-D5NG](D5NG-camera-safety-around-a-check.md)). FreeMoCap does not mount `CamerasViewSettingsOverlay`, which
   does this detect in SkellyCam. The playback tiles use `useZoomTransform` of the package. FreeMoCap has no copy.
2. **Pause (changes item 1 of ADR-SF47).** The display-only pause of the package stops only the draw of the camera
   tiles. The cameras, the recording, the realtime pipeline and the 3D viewport go on. The UI acknowledges each frame
   during a pause, and a resume shows the newest frame. The server state and the client contract have no pause field.
   There is no pause menu entry and no shortcut. Items 2, 3 and 4 of ADR-SF47 stay.
3. **Rescan counts.** `app_state` carries `device_changes` and `detected_changes` of skellycam, so that the package
   detects again after a plug-in.
4. **Realtime inclusion (keeps ADR-XAK5).** The header comment of `src/store/cameras-host.test.ts` states the rules.
   The choice is in the slice `realtimeCameras`, stored at `freemocap:cameras.realtimeEnabled`. The host gives its
   switch as the `rowEnd` of each camera row (`RealtimeCameraSwitch.tsx`), disabled for a camera that is not ticked.
5. **Saved settings.** The package reads the key `freemocap-camera-settings`. One time, the UI moves each
   `realtimeEnabled` into the new key, then removes `realtimeEnabled` and `settingsVersion` from the entries. The
   conversion leaves text that does not parse as it is.
6. **Tile texts (changes items 1, 4, 9 and 10 of ADR-PKC9).** The tile of the package draws the image and no label.
   Its bottom-left slot holds `CameraTileText.tsx`: the charuco line, the statistics line and the label of the camera
   list, "Cam N · <name>" (`shortCameraLabel`), with "D:". A long name ends with an ellipsis. Items 2, 3, 5, 6, 7 and
   8 of ADR-PKC9 stay.
7. **Camera rows (changes ADR-R5WP).** The rows, the failures, the warnings, the untick, the retry and the virtual
   camera follow the package. Item 9 of ADR-R5WP stays (`freemocap/tests/test_realtime_lifecycle.py`).
8. **Apply limit.** The host ends an apply that gets no answer in 120 s, with the text "The cameras gave no answer in
   120 s. Close the cameras, then connect them again." A correct apply of skellycam can wait for a detection, the
   process starts, 30 s for the open answers and 30 s for the warm-up.
9. **Virtual cameras.** The settings box has the check box "Include virtual cameras when detecting devices", with the
   text of the old app. The package holds the setting at `freemocap:cameras.filterVirtualCameras` and sends it with
   each detect. A value that the old app stored stays. No FreeMoCap code reads or writes the key.
10. **Blocked detect.** `detectBlocked` of the host and the first detect of item 1 use `selectCameraCheckRunning`: a
   certification run with no items (the start check or the full benchmark). Only then does the server refuse a detect
   (`quick-check-running`, `refuse_pipeline_start` in `freemocap/certify_app/quick_check.py`).
11. **Camera group contract.** `message-contract.ts` types `configs` and the camera `status` of `camera_groups` with
   the fields of skellycam's `CameraConfig` and `CameraStatusReport` that the package reads. No code casts the groups.
12. **Removed.** The auto-apply switch, "Recommend", "Clear saved settings" (the package has "Reset all" and "Reset"),
   the frame rate of each camera (the package has one rate for the group) and the custom resolution.

## Reason

- One copy of the camera screens ([ADR-9KFC](9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md)).
- A display-only pause needs no server route. The reason of ADR-SF47, a pause that failed, is gone.

## Consequences

- The detect of the package removes stored settings that do not parse, as the old copy did.
- The client refuses an `app_state` message with a camera state, a warning kind or a status field that item 11 does
  not list. A new value in skellycam needs the same change in `message-contract.ts`.
- The primary buttons of the package have dark text and icons.

## Evidence

- On 2026-12-16, Windows 11, Node 26, with no camera and no real server: `npx tsc --noEmit` gave 0 errors. `npm test`
  in `freemocap-ui` gave 323 passed and 1 skipped, then 10 and 56 passed. `npm run e2e` gave 121 passed and 1 skipped,
  without `example.spec.ts`, which detects the real cameras. The harness gave 5 passed (new streaming baseline). The fast suite (pytest 8) gave 2237 passed and 3 skipped.
  `tools/check_ui_style.py --all` passed. Playwright runs with fake cameras showed the row switch, the virtual-camera
  setting, a zoomed live tile with its overlay on the drawn person, the pause, and the zoom of the playback tiles.

## Alternatives rejected

- **Keep the FreeMoCap frame rate of each camera.** It needs a fork of the package rows.

## Open work

See [open-work.md](../open-work.md).
