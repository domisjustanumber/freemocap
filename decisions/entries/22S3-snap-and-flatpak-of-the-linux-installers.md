# 22S3 — A snap and a Flatpak of the Linux installers, built from the unpacked app

**Status:** accepted, 2026-12-14 (owner). The rules are in `packaging/linux/` and in the jobs `snap` and `flatpak` of
`.github/workflows/build-installers-pyinstaller.yml`. No absorb document states them.

## Decision

The owner decided these on 2026-12-14, for Ubuntu and Fedora
([installer builds](../../current-work-plans/installer-builds.md#linux-installers)):

1. **Files.** Linux has four kinds: AppImage and `.deb` (online and offline), and a snap and a Flatpak (online only).
2. **Packaging.** `packaging/linux/` of freemocap holds a `snapcraft.yaml` and a Flatpak manifest. Each wraps the
   unpacked app of electron-builder. The targets `snap` and `flatpak` of electron-builder are not used.
3. **Snap.** Name `freemocap`, strict confinement, base `core24`, extension `gnome`. Plugs `browser-support`,
   `camera`, `home`, `network`, `network-bind`, `opengl`. Grade `devel` until the Snap Store.
4. **Flatpak.** ID `org.freemocap.FreeMoCap`, from the domain freemocap.org. Runtime `org.freedesktop.Platform` 24.08
   and base `org.electronjs.Electron2.BaseApp`. First a single `.flatpak` file, then a FreeMoCap-hosted repository.
   Flathub is later work.
5. **App ID.** The `appId` `freemocap.app` of electron-builder does not change. It is also the macOS bundle ID.
6. **Folders.** The recordings stay in `~/freemocap_data` of the real home folder. In the snap, the launcher puts the
   EP packs and the model files in `$SNAP_USER_COMMON`, and `base-folder.ts` reads `$SNAP_REAL_HOME`. In the Flatpak,
   the XDG folders of the sandbox hold them, and the manifest gives `~/freemocap_data`.
7. **CI.** The build job puts the unpacked app, its version and a square icon in the artifact
   `linux-packaging-input`. The jobs `snap` and `flatpak` make the files. They are workflow artifacts, not release
   assets, and they are not signed.

## Reason

- The owner wants FreeMoCap in the Snap Store (Ubuntu App Center) and in the software apps of Fedora and KDE.
- Own files give control of the plugs, the permissions, the launcher and the folders. The snap target of
  electron-builder sets its own plugs and base.
- `$SNAP_USER_DATA` is copied at each refresh of a snap. EP packs and model files are large, so they go in
  `$SNAP_USER_COMMON`.
- Flathub bars manifests that an AI wrote and submissions that an AI opened.

## Consequences

- A strict snap cannot start the Blender of the user. The export of a sandbox becomes a hand-off
  ([open work](../open-work.md), "Blender hand-off").
- The automatic update of electron-updater does not apply to a snap or a Flatpak. The app must show a notice only.
- The camera plug of a snap does not connect automatically until the Snap Store grants it.

## Evidence

- The snap launcher, run outside a snap with `SNAP`, `SNAP_USER_COMMON` and `SNAP_REAL_HOME` set to test folders,
  starts the app under Xvfb. The server writes its data folder in `SNAP_REAL_HOME/freemocap_data`. **[RUN]** Ubuntu
  24.04
- `desktop-file-validate` and `appstreamcli validate --no-net` pass on the desktop file and the metainfo of the
  Flatpak. **[RUN]**
- A snap build and a Flatpak build: **[NV]**. This machine has no snapd and cannot reach Flathub. CI builds them.

## Alternatives rejected

- **The targets `snap` and `flatpak` of electron-builder.** Less control of the plugs, the permissions and the
  folders.
- **Flathub first.** Flathub bars AI-written manifests. A FreeMoCap repository comes first.

## Open work

See [open-work.md](../open-work.md), "Installers".
