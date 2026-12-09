# Intel Mac support: what is necessary to get it back

Date: 2026-12-03. Status: a review. No code changed. No decision is made.

This note uses Simplified Technical English. `[NV]` marks a fact that is not verified. A fact about an
Intel Mac is verified only by a report of `freemocap.certify` from an Intel Mac
([ADR-W3V7](../decisions/entries/W3V7-other-systems-only-through-certify.md)).

## 1. Summary

- Intel Mac (macOS x86_64) can come back without a build from source.
- The limits: CPU only, no MediaPipe, macOS 15 or later.
- Three pinned packages have no Intel Mac wheel: onnxruntime, mediapipe and numba.
- The largest cost is a policy change in skellytracker, not code.
- No person has run this branch on an Intel Mac. The support of upstream was also not validated.

## 2. State on 2026-12-03

- The branch `dom/sidecars-pipelines-jpegs` does not support Intel Mac. The owner left it out of the PR to
  `development` ([ADR-2VH5](../decisions/entries/2VH5-pr-target-development-and-one-pr-for-the-sidecar-branch.md),
  [open work](../decisions/open-work.md)).
- Upstream `development` has Intel Mac pieces. They came with its PR 941. The merge of `development` into this
  branch dropped them:
  - the build row `macos-15-intel` of `.github/workflows/build-installers-pyinstaller.yml`
    [@githubHostedIntelRunner];
  - the Intel markers of `pyproject.toml` (`numba==0.62.1`, a numpy override, a `numpy-typing-compat` constraint)
    [@numba062IntelMac; @numpyTypingCompat];
  - the tools `tools/merge_macos_update_metadata.py` and `tools/test_macos_update_metadata.py`;
  - the Intel recipe of the README.
- The README of upstream says that its Intel build "still needs native validation", that the hosted Intel job was
  not run, and that a local build reported "an unresolved Numba OpenMP library".
- The merge kept one Intel piece: `freemocap/system/tracker_capabilities.py` reports that MediaPipe is not
  available on an Intel Mac, and `freemocap-ui/src/components/mocap-setup/detector-options.ts` disables the
  MediaPipe choices. This includes the hands-only pipeline.

## 3. Why the branch has no Intel Mac

- `pyproject.toml` limits the uv `environments` to `platform_machine == 'arm64'` on macOS. Its comment says
  "Intel Mac is not supported, as in skellytracker."
- The source is a decision of skellytracker: its entry MSH0 ("On Mac, we only support arm64 going forward"),
  which is now item 6 of its entry N6E8. The decision is absorbed into the `pyproject.toml` of skellytracker.
  The test `tools/tests/test_dependency_pins.py` of skellytracker enforces it.
- The reasons of that decision: MediaPipe 0.10.30 and later and ONNX Runtime 1.24 and later have no Intel Mac
  wheel; a fallback to MediaPipe 0.10.21 needs `numpy<2`. The 0.10.21 release has the pose Tasks API that
  skellytracker uses, so the API is not the blocker
  [@mediapipe01021Intel; @mediapipe01021Requirements; @mediapipe01021Pose]; Apple stated that macOS 26 is the last release for Intel Macs.

## 4. The blockers

Source: the wheel file names on PyPI, read on 2026-12-03 [@pypiWheelFilesIntelMac2026]. Python is CPython 3.13
(`requires-python` is `==3.13.18`).

| Package (pin of this branch) | macOS x86_64 wheel | Last version with one |
|---|---|---|
| onnxruntime 1.30.0 (skellytracker) | none, from 1.24.1 to 1.32.0 | 1.23.2 |
| mediapipe 1.2.2 (skellytracker extra) | none | 0.10.21, only to CPython 3.12 and `numpy<2`: no version works |
| numba 0.68.0 (`>=0.65.1`) | none | 0.62.1, needs `numpy<2.4` |
| llvmlite 0.50.0 (numba needs it) | none | 0.45.1 |
| cbor2 6.1.5 | none | 5.7.1 |
| numpy 2.5.5 (exact pin of four siblings) | yes, but not with numba 0.62.1 | 2.3.5 |
| numpy-typing-compat 20260602.2.5 | needs numpy 2.5 | 20260602.2.3 |

- These packages are correct at their pins: opencv-contrib-python, av, pyarrow, scipy, scikit-learn, msgspec,
  pydantic-core, polars, psutil, pyobjc, onnx, pyinstaller, libsass and soxr.
- opencv-contrib-python 5.1.0.95 has only `macosx_15_0` wheels. So each Mac needs macOS 15 or later.
- A resolve of all third-party packages of freemocap and its sibling packages for `x86_64-apple-darwin`,
  CPython 3.13.18, wheels only, passes (106 packages, uv 0.13.7) with these Intel pins:
  `numba==0.62.1`, `numpy==2.3.5`, `onnxruntime==1.23.2`, `cbor2==5.7.1`,
  `numpy-typing-compat==20260602.2.3`. The resolve did not use the real project with its path sources.
- The camera code is not a blocker. skellycam has no native code and no architecture marker.
- CoreML is not available: skellytracker limits it to arm64. The execution provider is `cpu`.

## 5. numba

- No code of freemocap, skellycam, skellytracker or skellyforge imports numba.
- `pyproject.toml` of freemocap lists `numba>=0.65.1`. It is a leftover of `aniposelib`.
- The one user is `librosa`, which `skelly_synchronize` needs. That package calls only
  `librosa.load(path, sr=None)` in two files, on WAV files that ffmpeg made.
- Its `pyproject.toml` says that a direct read with `soundfile` can replace librosa. The owner decided
  "not now" on 2026-11-19.
- Installed size on Windows with numba 0.68.0: llvmlite 116 MB, numba 21 MB, librosa 4 MB.
- If `skelly_synchronize` reads the WAV files with `soundfile`, then numba, llvmlite and librosa go. One blocker
  goes, the numpy override goes, the OpenMP risk goes, and the installer is about 141 MB smaller. onnxruntime
  and MediaPipe stay as blockers.

## 6. The changes that are necessary

### skellytracker (first)

1. A new decision entry that supersedes item 6 of N6E8: Intel Mac is back, CPU only, no MediaPipe. It must
   also allow a second ONNX Runtime version on one OS:
   `onnxruntime==1.23.2 ; sys_platform == 'darwin' and platform_machine == 'x86_64'`. Size: small. It is a
   policy reversal. Risk: the EP catalog and certify assume one ONNX Runtime version.
2. `pyproject.toml`: the Intel environment, the ONNX Runtime marker, no mediapipe on Intel. Also its pin test,
   its README and `tools/onnx_stack.py`. Size: medium.
3. Tests for the platform tag `darwin_x86_64` in the catalog, the recommendation, the self-test and the
   installer. They run on each system. Size: small.

### freemocap

4. `pyproject.toml`: the Intel environment, the numba markers (or no numba, see section 5), the overrides
   `numpy==2.3.5` and `cbor2==5.7.1`, the constraint for `numpy-typing-compat`, a new lock. Size: medium.
   Risk: the code is tested only on numpy 2.5.5.
5. A CI job on Linux or Windows that installs the Intel pin set and runs the fast suite. It finds API
   differences without an Intel Mac. Size: small to medium.
6. The build row `macos-15-intel`, and one `latest-mac.yml` for two architectures. The script
   `.github/scripts/update_metadata.sh` writes one label for all Mac files, so it cannot do this. Port the
   tool of upstream to `tools/` with its test. Size: small to medium. Risk: a wrong file gives an Intel
   user the arm64 download.
7. A certify check that runs real numba code in the bundle, if numba stays. Today `bundle-imports` only
   imports numba. Load the skill `verify-on-other-systems` for this work. Size: small to medium.
8. A root decision entry that mirrors the entry of skellytracker, the README, and the migration plan
   `current-work-plans/02-pipeline/skellytracker-2-migration.md` (its lines on "Drop Intel Mac"). Size: small.

### skellycam, skellyforge, skelly_synchronize

No change is necessary for wheels. The numpy override of freemocap replaces their exact pin `numpy==2.5.5`.

## 7. Not verified

Each item needs a certify report from an Intel Mac.

- `[NV]` onnxruntime 1.23.2 loads the models and the preprocess graphs of skellytracker and gives correct
  results on CPU.
- `[NV]` numba 0.62.1 and llvmlite 0.45.1 work in the PyInstaller bundle, with the OpenMP library.
- `[NV]` Camera capture in the signed app.
- `[NV]` The hosted job `macos-15-intel` builds and signs, and electron-builder obeys `--x64` although
  `electron-builder.json` names only `arm64`.
- `[NV]` electron-updater selects the x64 file on an Intel Mac. The label of the Intel file must not contain
  "arm64". This is from memory.
- `[NV]` The speed of CPU tracking on Intel hardware.
- Not checked on this system: freemocap on numpy 2.3.5 (change 5 checks it); cbor2 5.7.1 against the calls of
  freemocap and `freemocap-stream`.

## 8. Handoff

Read this section to continue the work in a new session.

**Read first**

| Source | The question that it answers |
|---|---|
| This note | The facts and the change list |
| [`../AGENTS.md`](../AGENTS.md), "Other systems only through certify" | How a fact about an Intel Mac becomes verified |
| [`../decisions/open-work.md`](../decisions/open-work.md), item "Intel Mac" | The state in the log |
| `decisions/entries/N6E8-onnxruntime-1-30-on-each-os.md` of skellytracker, item 6 | The rule that must be reversed |
| `tools/tests/test_dependency_pins.py` of skellytracker | The test that enforces the rule |
| `git show upstream/development:pyproject.toml`, and the same for the installer workflow and `tools/merge_macos_update_metadata.py` | The Intel pieces of upstream |

**Decisions of the owner that are open, in this order**

1. Does Intel Mac come back, with the limits of section 1?
2. Does `skelly_synchronize` drop librosa (section 5)? A yes removes numba from the work.
3. Does skellytracker allow a second ONNX Runtime version on macOS?
4. Who has an Intel Mac that can run certify and send the report?

**Next actions, when decision 1 is yes**

1. skellytracker session: the entry and changes 1 to 3 of section 6.
2. freemocap session: changes 4 and 5. They run on each system.
3. freemocap session: changes 6 to 8.
4. A certify run on an Intel Mac. Then remove the `[NV]` marks that the report settles.

**Constraints**

- Do not write a script or a manual step for a person on an Intel Mac. Add a check to the self-test.
- A change of skellytracker is made in its repository, by its session.
- Each new decision gets one entry in the decision log.

**The start prompt for a new session**

> Read `research/intel-mac-support.md`. Ask me the open decisions of section 8, then continue with the next
> actions.
