# VM15 — Blender hand-off, update notice and camera notice of the snap and the Flatpak

**Status:** accepted, 2026-12-14 (owner). The rules are in `freemocap/core/blender/hand_off.py`, the endpoints
`/freemocap/blender/hand-off` and `/freemocap/blender/hand-off/targets`, and `freemocap-ui/electron/main/services/install-kind.ts`.
No absorb document states them.

## Decision

The owner decided these on 2026-12-14, for the snap and the Flatpak of [22S3](22S3-snap-and-flatpak-of-the-linux-installers.md):

1. **Install kind.** The Electron main process finds the install kind from the environment: `snap`, `flatpak`,
   `appimage`, `deb` or `other`. The renderer reads it from the preload. The snap and the Flatpak are sandboxed.
2. **Blender hand-off.** A sandbox does not start Blender and does not include a Blender. The export to Blender
   becomes a dialog with step-by-step instructions for the Blender of the user:
   - The user picks the Blender version: 5.2 (default), 4.5 or 4.2.
   - The server builds the add-on extension ZIP for that version and puts it in the recording folder.
   - The dialog gives a link to the blender.org download page and a button that opens the recording folder.
   - The steps show the exact values for the Load Data panel of the add-on: the recording folder, the import route
     and the run.
3. **Updates.** In a sandbox, the update banner shows a notice only. The software app of the user installs the
   update. The download and the install of electron-updater refuse in a sandbox.
4. **Snap camera.** When the `camera` plug of the snap is not connected, the camera panel tells the user to turn on
   the camera permission or to run `sudo snap connect freemocap:camera`.
5. **Storage.** The Blender package store uses `XDG_CACHE_HOME` before `~/.cache`. In the Flatpak, this is the cache
   folder of the sandbox.
6. **Scope.** The AppImage and the `.deb` keep the current Blender export.

## Reason

- A strict snap or a Flatpak cannot run a program in the home folder of the user. The owner does not want a
  FreeMoCap copy of Blender.
- The owner wants as much help for the user as the sandbox permits: links, a folder button and steps.
- A snap or a Flatpak cannot replace its own files. The store or the Flatpak repository updates it.

## Consequences

- The owner said that the hand-off needs tidying later. The same hand-off can apply to all platforms, together with
  a Load Data setting in the add-on ([open work](../open-work.md), "Blender hand-off").
- The sandbox cannot ask the version of the Blender of the user, so the user picks it.

## Evidence

- `freemocap/tests/test_blender_hand_off.py`: 4 tests pass. **[RUN]**
- A real build of the hand-off for Blender 5.2 gives an extension ZIP with the manifest range 5.2.0 to 5.3.0 and a
  pyarrow wheel for Python 3.13. **[RUN]** Ubuntu 24.04
- `electron/main/services/install-kind.test.cjs`: 3 tests pass. **[RUN]**
- `e2e/blender-hand-off.spec.ts` shows the dialog and the snap camera notice in Electron with a stubbed server. **[RUN]**
- The hand-off in a real snap or Flatpak: **[NV]**. This machine has no snapd and no Flatpak runtime.

## Alternatives rejected

- **A FreeMoCap copy of Blender.** The owner rejected it.
- **A Flatpak permission to run the Blender of the user.** It removes most of the sandbox, and the snap still needs
  another path.

## Open work

See [open-work.md](../open-work.md), "Blender hand-off".
