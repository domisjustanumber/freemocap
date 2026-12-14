# PY97 — Repair of the minimal installer build, with a start test of the frozen server

**Status:** accepted, 2026-12-14 (owner). The rules are in the workflow
`.github/workflows/build-installers-pyinstaller.yml`, `freemocap-ui/electron-builder.json`, `freemocap.spec` and
`pyproject.toml`. No absorb document states them.

## Decision

The owner approved step 1 of the order of work of
[installer builds](../../current-work-plans/installer-builds.md#order-of-work) for the Linux installers on 2026-12-14.

1. **skellylogs source.** The `skellylogs` line under `[tool.freemocap.workspace.sources]` of `pyproject.toml` names
   `https://github.com/domisjustanumber/skellylogs` and the branch `dom/deps_bump_and_certify`. When
   `freemocap/skellylogs` merges the branch, the line goes back to that repository.
2. **Install.** The workflow installs with `uv sync --locked --no-default-groups --no-editable`. Each later step uses
   `uv run --no-sync`.
3. **skellytracker build file.** The workflow runs `tools/write_build_info.py` of skellytracker before the install.
4. **skellycam files.** `freemocap.spec` collects `REASON_CODES.md`, `build_info.json` and
   `core/camera/known_cameras.json` of skellycam.
5. **Native modules.** `electron-builder.json` sets `"npmRebuild": false`. The packed app uses the compiled Node-API
   file of `@cbor-extract/cbor-extract-<os>-<arch>`.
6. **Start test.** After PyInstaller, the workflow starts the frozen server with `--port`, an empty data folder and
   telemetry off. It reads `/health`, calls `POST /shutdown` and requires exit code 0. The test needs no camera.
7. **Update check.** `update-handler.ts` takes `autoUpdater` from the default export of `electron-updater`, as
   `api.ts` does.
8. **deb dependency.** The `.deb` depends on `libgl1`, not on `libgl1-mesa-glx`.
9. **Build branch.** A push to `agent/installer-build` of the fork runs the workflow for Linux only, not signed. A job
   `plan` selects the systems. Each other push, tag and manual run builds each system.

## Reason

- Items 1 to 6 repair faults 1 to 5 of [installer builds](../../current-work-plans/installer-builds.md#faults-and-repairs).
- Item 7: `electron-updater` is CommonJS. Its `autoUpdater` is a getter that the named-export detection of Node does not
  find. A namespace import gives `undefined`. The constructor of `UpdateHandler` then stops with "Cannot set properties
  of undefined (setting 'autoDownload')", and the app does no update check. The fault is in the bundle of each OS
  [NV] on Windows and macOS.
- Item 8: Ubuntu 24.04 has no package `libgl1-mesa-glx`. `libgl1` is in Ubuntu 22.04 and 24.04 and in Debian.
- Item 9: an installer build takes a long time. The owner wants one branch that starts it, not each push.

## Evidence

Runs on 2026-12-14 on Ubuntu 24.04 x86-64 with no GPU and no camera. freemocap at `1113add` with the changes of this
entry. skellytracker `a305e08`, skellycam `48687b1`, skellylogs `62f7103`. uv 0.11.32, PyInstaller 6.22.3,
electron-builder 26.8.1, Electron 45.3.4, Node 22.

- `uv sync --locked --no-default-groups --no-editable`: each sibling installs in `site-packages`, none as an
  editable install. **[RUN]**
- PyInstaller: 78 s, a bundle of 1.4 GB. The bundle holds the three skellycam files, and `skellytracker._build_info`
  is in `PYZ-00.pyz`. Without item 4 the bundle holds none of the three files. **[RUN]**
- The start test of item 6, run as the workflow step: the server answers `/health` in 9 s and stops with exit code 0.
  **[RUN]**
- `electron-builder --linux dir` without item 5 stops with "Could not detect abi for version 45.3.4 and runtime
  electron". With item 5 it passes, and `app.asar.unpacked` holds `node.napi.glibc.node` of `cbor-extract`. **[RUN]**
- AppImage (640 MB) and `.deb` (486 MB): built. Under Xvfb, the unpacked app, the AppImage and the installed `.deb`
  start the server, and `/health` answers. Without item 7 the log shows the error of item 7. With item 7 the app
  starts its update check. **[RUN]**
- `apt-get install` of the `.deb` on Ubuntu 24.04 resolves each dependency, installs and removes the package. **[RUN]**
- `skellytracker_commit` in `/freemocap/onnx/system_information` stays null in the frozen server.
  `_probe()` in `skellytracker/core/system/runtime.py` reads only the PEP 610 record. Only `certification.py` reads
  `_build_info`. **[READ]**

## Alternatives rejected

- **An editable install with a PyInstaller hook.** PyInstaller does not follow the import hook of setuptools.
- **An npm rebuild of `cbor-extract` for Electron.** It needs a compiler on each runner and failed on Windows with
  "Could not find any Visual Studio installation to use". The compiled Node-API file needs no rebuild.

## Open work

See [open-work.md](../open-work.md), "Installers".
