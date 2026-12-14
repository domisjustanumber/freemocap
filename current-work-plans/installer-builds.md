# Installer builds: state and next steps

Status: work plan, 2026-12-14. Faults 1 to 5 are repaired in the code
([ADR-PY97](../decisions/entries/PY97-repair-of-the-minimal-installer-build.md)). The Linux work is under
[Linux installers](#linux-installers).

This document is for a session that starts from a fresh clone. It gives the state of the installers, the faults, the
tested repairs, the design, the open decisions and the order of work. It is not normative.

Each fact has one of these marks:

- **[RUN]**: verified by a run. The text gives the system.
- **[READ]**: read in the code or in a CI log. No run.
- **[NV]**: not verified.

## Summary

- The last release with installers is `v2.0.0-alpha.26` (2026-11-11). It has the older code.
- No installer can be built from the new code without changes.
- On 2026-12-14, a rehearsal in a clean clone made a full Windows installer with three small changes. It is not signed,
  and nobody installed it. The frozen server of that build starts, answers and stops. **[RUN]** Windows 11
- The first goal is the **minimal installer** on Windows. Then do Linux and macOS. Do the offline installers last.

## Owner decisions

These decisions are in force:

| Decision | Source |
|---|---|
| One build for each OS: Windows x64, macOS arm64, Linux x64. No CUDA build. | [migration plan](02-pipeline/skellytracker-2-migration.md), items F2 and F2b |
| The file labels are `windows-x64`, `macos-arm64` and `linux-x64`. A release has no copies under the old names. | The same |
| The minimal installer is the primary installer. It holds the CPU build and MediaPipe. It downloads EP packs and model files at run time. | skellytracker ADR-S4T7 |
| An offline installer is the same frozen app plus two read-only folders, `eps/` and `models/`. It has no automatic update for now. | skellytracker ADR-S4T7 |
| The kinds are `-offline` (each OS), `-nvidia-offline` (Windows, Linux) and `-amd-offline` (Linux). | skellytracker ADR-S4T7 |
| `-amd-offline` waits for a passed certify report from a Linux system with an AMD GPU. | skellytracker ADR-X08T |
| The NVIDIA offline installer needs an additional permission under AGPL section 7. skellytracker has the text in `ADDITIONAL-PERMISSION.md`. freemocap does not have it. | skellytracker ADR-1T7J |
| Do not split an installer because of its size. A file that is too large for a GitHub release goes to another host. | skellytracker ADR-S4T7 |
| Intel Mac is out of scope. | [ADR-2VH5](../decisions/entries/2VH5-pr-target-development-and-one-pr-for-the-sidecar-branch.md) |

The skellytracker entries are in `decisions/entries/` of the skellytracker branch that
[`pyproject.toml`](../pyproject.toml) names.

### Shelved questions

On 2026-12-08 the owner shelved the installer questions, to consult the freemocap team first. The owner gave answers to
some of them before that. The owner answered them on 2026-12-14:

| Question | Last answer |
|---|---|
| Does the download prompt show before the required start check, in the same dialog? | Yes (2026-12-14) |
| Do two environment variables give the bundled folders to each process? | Yes (2026-12-14) |
| Does an EP install start the quick check by itself? | Yes, only when the pair has no valid pass (2026-12-14) |
| Do the offline kinds ship only the installer, with no portable zip and no server zip? | Yes (2026-12-14). A later item reduces the list of builds. |

The repair of the minimal installer does not depend on these questions.

On 2026-12-04 the owner put the installer repair after the v2.0.0 prerelease. On 2026-12-14 the owner asked for this
document, so that a session on another device can work on the installers.

## Linux installers

The owner decided these on 2026-12-14 for Ubuntu and Fedora:

| Decision | Detail |
|---|---|
| Files | AppImage and `.deb` (online and offline kinds), and a snap and a Flatpak (online only). |
| Snap | Name `freemocap`, strict confinement, base `core24`. Plugs `camera`, `network`, `network-bind`, `opengl`, `home`. A `snapcraft.yaml` of freemocap wraps the unpacked app of electron-builder. The Snap Store comes after the snap builds and runs. |
| Flatpak | ID `org.freemocap.FreeMoCap` (freemocap.org). A manifest of freemocap wraps the unpacked app. First a single `.flatpak` file, then a FreeMoCap-hosted repo. Flathub is later work. |
| App ID | `appId` `freemocap.app` does not change. It is also the macOS bundle ID. |
| Folders in a sandbox | The launcher sets the skellytracker store and cache variables to folders inside the sandbox. Recordings stay in `~/freemocap_data`. |
| Updates in a sandbox | A notice only. The store updates the app. |
| Blender in a sandbox | A hand-off to the Blender of the user: a dialog that opens the recording folder, the blender.org download page and the add-on ZIP, with the steps and the values of Load Data. FreeMoCap builds the add-on ZIP for the Blender version that the user picks. AppImage and `.deb` keep the export of today. |
| CI | The Linux job runs on the fork, not signed. A push to `agent/installer-build` runs only the Linux job. The Actions settings of the fork allow the actions of GitHub and `astral-sh/setup-uv@*`, `azure/trusted-signing-action@*`, `snapcore/action-build@*` and `flatpak/flatpak-github-actions/flatpak-builder@*`. Without one of them, each run ends with `startup_failure`. |
| skellylogs | From `domisjustanumber/skellylogs`, branch `dom/deps_bump_and_certify`. |
| Pings | Not in this work. A separate task reviews the pings. |
| Snap camera | When the `camera` plug is not connected, the camera panel tells the user how to connect it. |

Order: step 1 (done on Linux, [ADR-PY97](../decisions/entries/PY97-repair-of-the-minimal-installer-build.md)), the
build branch (done), the snap and the Flatpak (files done, [ADR-22S3](../decisions/entries/22S3-snap-and-flatpak-of-the-linux-installers.md),
CI build not run), the changes for a sandbox (done,
[ADR-VM15](../decisions/entries/VM15-blender-hand-off-of-the-snap-and-the-flatpak.md)), the EP packs for Linux and
Windows (done, [ADR-47T3](../decisions/entries/47T3-wheel-ep-pack-install-and-remove.md)), the first-start prompt (done,
[ADR-4RXT](../decisions/entries/4RXT-download-prompt-of-the-first-start.md)). A fork builds each system without a
signature ([ADR-WH3F](../decisions/entries/WH3F-installer-signing-only-in-the-freemocap-repository.md)).

## Faults and repairs

### 1. The dependency checkout stops: wrong skellyforge branch

`[tool.freemocap.workspace.sources]` of [`pyproject.toml`](../pyproject.toml) named the branch `dom/deps-bump` of
skellyforge. That branch is not on the fork. The branch is `dom/deps_bump_and_certify`.
`tools/checkout_ci_dependencies.py` stopped with exit code 128. **[RUN]** Windows 11

Repaired: `pyproject.toml` and the clone command in `README.md` name the correct branch. With this change, the tool
clones all the siblings. **[RUN]** Windows 11

The same table has no branch for skellylogs, so the tool clones `main` of `freemocap/skellylogs`. The branch
`dom/deps_bump_and_certify` of `domisjustanumber/skellylogs` has a repair of the exit (commit `ec7944c`) and the certify
tree rule (commit `a13ff82`). `main` does not have them. **[READ]** Use the fork branch, or merge it into `main` first.

### 2. The frozen server does not start

skellycam and skellylogs install in editable mode through an import hook of setuptools. PyInstaller does not follow that
hook, so the bundle does not hold them.

Repair: install with `uv sync --locked --no-default-groups --no-editable`. The frozen server then starts in about 2 s.
`/health` and `/freemocap/onnx/system_information` answer, and `POST /shutdown` gives exit code 0. **[RUN]** Windows 11,
one run. Linux and macOS: **[NV]**

Two rules follow from this repair:

- Use `uv run --no-sync` after the install. A plain `uv run` can install the editable packages again.
- uv does not build a path source again when only a `.py` file changed. **[RUN]** PyInstaller takes the siblings from the
  installed packages. **[RUN]** Write each build file of a sibling before the install. After a change of a sibling, add
  `--reinstall-package <name>`.

### 3. electron-builder fails at `cbor-extract`

`cbor-x` brings the optional native module `cbor-extract`. electron-builder tries to rebuild it.

- On this branch, the rebuild stops with "Could not detect abi for version 45.3.4 and runtime electron". **[RUN]**
  Windows 11. This step is the same on each OS, so expect the fault on Linux and macOS too. **[NV]**
- On upstream `development`, the Windows job stops with "Could not find any Visual Studio installation to use"
  ([run of 2026-12-02](https://github.com/freemocap/freemocap/actions/runs/46891367393)). **[READ]**

Repair: set `"npmRebuild": false` in [`electron-builder.json`](../freemocap-ui/electron-builder.json). The package
`@cbor-extract/cbor-extract-<os>-<arch>` has a compiled Node-API file, and the packed app holds it. The NSIS build then
passes and gives an installer of 409 MB. **[RUN]** Windows 11. The load of that file in the packed app: **[NV]**

### 4. The bundle lacks three files of skellycam

[`freemocap.spec`](../freemocap.spec) does not collect these files **[RUN]**:

- `skellycam/core/camera/known_cameras.json`, which `core/certify/catalog.py` of skellycam reads;
- `skellycam/REASON_CODES.md`;
- `skellycam/build_info.json`, the commit for the certify report.

Repair: add them in the spec, for example with
`collect_data_files('skellycam', includes=['REASON_CODES.md', 'build_info.json', 'core/camera/known_cameras.json'])`.
This call finds the three files. **[RUN]** A build with it: **[NV]** `skellycam.spec` of skellycam collects the same files.

### 5. The build identity is not complete

- **skellytracker.** The frozen server gives `skellytracker_commit: null`. **[RUN]** Run
  `python tools/write_build_info.py` in the skellytracker checkout before the install. The tool wrote its file in the
  rehearsal. **[RUN]** Its result in a frozen app: **[NV]**
- **freemocap.** The workflow writes `freemocap/build_info.py` after the install. That order is correct: PyInstaller
  takes the Python files of freemocap from the checkout, not from the installed package. **[RUN]**
- **The modified flag.** The workflow uses a plain `git status`. The app uses the shared tree rule. The two can disagree
  about an untracked code file. skellycam has `tools/build_info.py` for this. The flag is not necessary for a build that
  starts ([open work](../decisions/open-work.md), "The tree rule of the kit").
- **Certify evidence.** A report from an installed app is a record only, until the bundle has a manifest of file hashes
  ([ADR-TV0V](../decisions/entries/TV0V-modified-code-standard-of-format-1-11-0-in-freemocap.md)).

### 6. macOS: Apple refuses the notarization

The three upstream runs since 2026-11-29 failed on macOS. The last one gives HTTP 403: "A required agreement is missing or
has expired". **[READ]** A person with the Apple developer account must accept the agreement. No code change repairs it.
[`APPLE_SIGNING.md`](../.github/APPLE_SIGNING.md) gives the secrets and the credential check.

### 7. CI cannot run on the fork

- GitHub Actions is off in `domisjustanumber/freemocap`, and that repository has no Actions secret. **[READ]**
- The Windows job and the macOS job stop at once when a signing secret is absent. **[READ]**
- The new workflow never ran in CI.
- Upstream Linux jobs passed, but no step of the workflow starts the server. A green build does not prove that the app
  starts. **[READ]**

Add a step after PyInstaller that starts the server with `--port`, reads `/health` and calls `POST /shutdown`. It needs
no camera. It finds fault 2 on each OS.

The owner must choose where CI runs: upstream with its secrets, or the fork with an unsigned mode of the workflow.

## Rehearsal commands

These commands made the Windows installer on 2026-12-14, with uv 0.13.7, Python 3.13.18, PyInstaller 6.22.3,
electron-builder 26.8.1 and Electron 45.3.4. The siblings were skellycam `48687b18`, skellytracker `a305e080`,
skellyforge `df763906`, skellysync `2291bb6b`, the Blender add-on `de3bc5a4`, skellylogs `d74175bf` and skellypings
`b40886c0`.

Use an empty folder only for the build. The tool clones the siblings next to the checkout. Do not use the folder of your
development checkout, because its siblings are editable.

1. Clone the branch that holds this document into `freemocap/` in the empty folder.
2. In `freemocap/`, run:

```bash
python tools/checkout_ci_dependencies.py
(cd ../skellytracker && python tools/write_build_info.py)   # was not part of the rehearsal build
uv venv
uv sync --locked --no-default-groups --no-editable
uv run --no-sync pyinstaller ./freemocap.spec --noconfirm
```

4. Test the frozen server. Use a free port and an empty data folder. A start with no `--port` stops the program that
   uses port 53117.

```bash
FREEMOCAP_BASE_FOLDER=<empty folder> ./dist/freemocap_server/freemocap_server --port 53990
curl http://localhost:53990/health
curl -X POST http://localhost:53990/shutdown
```

5. Build the app and the installer:

```bash
cp -r dist/freemocap_server freemocap-ui/freemocap_server
(cd packages/freemocap-client && npm ci --ignore-scripts && npm run build)
cd freemocap-ui
npm ci
npx tsc && npx vite build
npx electron-builder --publish never --win nsis -c.npmRebuild=false
```

The freeze took 76 s and the packaging took 88 s. The server folder is about 924 MB.

On Linux, use `--linux`. On macOS, use `--mac -c.mac.notarize=false -c.mac.hardenedRuntime=false`. **[NV]**

For development and tests, use a second folder with the editable install
([`AGENTS.md`](../AGENTS.md#3-install-and-test)).

## What the rehearsal did not prove

- The install, the start and the uninstall of the app, and the start of the server by Electron.
- A camera, a realtime session, a post-hoc run or a model download in the frozen app.
- `freemocap_server --certify-realtime`, the stdin pipe and `PeekNamedPipe` in the frozen app.
- An EP pack in the frozen app. The server read the state of the EP store, but ran no inference.
- The signed build, the automatic update, and each fact about Linux and macOS.

## Order of work

Each step that decides something needs a decision entry. Load the skill
[`change-decision-log`](../.claude/skills/change-decision-log/SKILL.md). The entry of step 1 must hold the results of its
own runs, not only a link to this document.

1. **Repair the minimal build.** Do faults 1 to 5 in `pyproject.toml`, `freemocap.spec`,
   `freemocap-ui/electron-builder.json` and the
   [workflow](../.github/workflows/build-installers-pyinstaller.yml). Add the start test of the server. Run the
   rehearsal again with the changed files.
2. **Test the app on Windows.** Install it, start it, download the model files, process a recording, run the start
   check, and uninstall it. Tell the owner before a camera opens.
3. **Run CI** for the three systems, when the owner chose the place. The owner arranges the Apple agreement.
4. **Add the EP packs to the app.** Without this step, a user of the minimal installer has no CUDA and no TensorRT for
   RTX. Done on the Linux branch with [ADR-47T3](../decisions/entries/47T3-wheel-ep-pack-install-and-remove.md).
5. **Add the first-start prompt** for EP packs and model files. Done on the Linux branch with
   [ADR-4RXT](../decisions/entries/4RXT-download-prompt-of-the-first-start.md). Electron also gives the bundled folders.
6. **Build the offline kinds**, after the answers to the shelved questions.
7. **Change the download page** in `freemocap-docs/src/components/download/`, for the offline kinds and the second host.

Remove the items "Frozen build" and "Installer for isolated systems" of the [open work](../decisions/open-work.md) when
their work is done. Delete this document when the last step is done.

## Interface of skellytracker for steps 4 to 6

The facts are from the skellytracker session, at commit `a305e080`. The paths are relative to the skellytracker
repository. Read the code again before you use them.

### Bundled folders

- `eps.use_bundled_resources(eps_dir=..., models_dir=...)` of `skellytracker.core.eps` sets
  `SKELLYTRACKER_EP_BUNDLE_DIR` and `SKELLYTRACKER_MODELS_DIR`. Call it one time, before each other EP call and before a
  child process starts. Electron can set the two variables instead. **[READ]**
- `spawn` children get both variables. **[RUN]** Windows, from source
- skellytracker looks in the bundled folder first, then in the EP store. `PackStatus.place` is `bundled` or `store`. Do
  not show Remove for `bundled`. **[READ]**
- A pack file with a path of 240 characters or more makes its pack unusable. The NSIS installer lets the user choose the
  folder, so a deep folder can stop an EP. **[READ]**
- `certify("full")` passed on `trt-rtx` and `cuda` from a read-only folder. **[RUN]** Windows, not frozen

### The command that fills the folders

Run it on the OS of the build. It has no option for another OS.

| Kind | Command |
|---|---|
| `-offline` | `skellytracker-eps bundle --out FOLDER` |
| `-nvidia-offline` | `skellytracker-eps bundle cuda trt-rtx --out FOLDER` |
| `-amd-offline` | `skellytracker-eps bundle migraphx --out FOLDER` |

No run used real packs. **[NV]** Put only the `<pack_id>` folders of `FOLDER/eps` in the installer, not `.lock`,
`.partial` and `.staging`.

### Estimated sizes of the offline installers

No offline installer was built. These are sums of the alpha.26 files, the wheels and the model files (0.80 GiB). **[NV]**

| Kind | Windows `.exe` | `.deb` | `.AppImage` | `.dmg` |
|---|---|---|---|---|
| `-offline` | 1.12 GiB | 1.20 GiB | 1.34 GiB | 1.22 GiB |
| `-nvidia-offline` | **2.18 GiB** | 2.50 GiB | 2.64 GiB | none |
| `-amd-offline` | none | 7.83 GiB | 7.97 GiB | none |

The Windows NVIDIA installer is a risk. The release job refuses a file over 2 GB, and NSIS can have a limit near the same
size. **[NV]** Another host does not remove a limit of NSIS. Test the size before you build this kind. The owner must
choose a repair, for example another Windows format, or no files of the high-resolution pipeline in this kind.

The manual workflow [`test-bucket.yml`](../.github/workflows/test-bucket.yml) uploads a file to Cloudflare R2. The
installer workflow has no such upload.

### Install of an EP pack and the prompt

- `eps.recommend("performance")` gives `offers` for this system. `eps.plan_install([key])` gives the download size, the
  disk size, the licence and the addresses. `eps.install(plan, progress=, cancel=)` installs. **[READ]**
- `plan_pipeline_download(pipeline_key)` and `download_models(plan, progress=, cancel=)` do the same for the model files.
  A real download passed. **[RUN]** Windows, from source
- The task files of MediaPipe are in no plan. They download at the first use (skellytracker ADR-T0C1).

The app installs, updates and removes the packs `cuda`, `trt-rtx` and `migraphx`
([ADR-47T3](../decisions/entries/47T3-wheel-ep-pack-install-and-remove.md)). A real install on a GPU is not tested.
**[NV]**

### PyInstaller hooks

`hook-skellytracker.py` collects the YAML files, the JSON files and the test media. `hook-onnxruntime.py` collects ONNX
Runtime, and `windowsml` on Windows. They collect no GPU EP. The ONNX Runtime hook did not run on Linux or macOS.
**[NV]**

## Read first

| Source | Question |
|---|---|
| [`AGENTS.md`](../AGENTS.md) | What are the rules of this repository? |
| [Open work](../decisions/open-work.md), "Not built" | What else is open for the frozen build and for certify? |
| [`build-installers-pyinstaller.yml`](../.github/workflows/build-installers-pyinstaller.yml) | What does CI do now? |
| [Certification spec](02-pipeline/certification.md) | Which rules apply to EP packs and to the build identity? |
| [Migration plan](02-pipeline/skellytracker-2-migration.md), items 11 and F2 | How do the names and the automatic update work? |
| skellytracker `specs/sidecar-implementation-plan.md`, stage 2.6 | What is the state of the EP install and the bundle command? |
