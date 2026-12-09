# Open work

This file holds the open work of the [decision log](README.md). Read the items that apply to your
task. Delete an item when its work is done. The PR that closes an item records the result.

- **Private data.** `tools/check_private_data.py` passes (2026-12-04). Two sources stay
  ([ADR-0001](entries/0001-decision-log-agents-md-and-private-data.md)):
  - `freemocap/api/http/blender/blender_router.py`: `ExportToBlenderRequest` uses `FREEMOCAP_TEST_DATA_PATH` as a
    real field default. The contract does not hold this request now. A later contract refresh can write a user-folder
    path from it. The user decides the default.
  - The example of `StartRecordingRequest` in `../skellycam/skellycam/api/http/cameras/camera_router.py` gives a
    user-folder path. `openapi.json` holds a redacted copy; a refresh keeps each existing example. Give the example
    a fixed `~/skellycam_data/...` string in skellycam.
- **Kit units that wait for the owner** ([ADR-J18H](entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md)).
  `[sync] skip` of `kit.toml` holds `.github/workflows/doc-checks.yml`, `CITATIONS.md`, the block `AGENTS.md#sources`
  (and with it the `research/` module log), `tools/check_other_systems.py` with its test and its hook block. The owner decides each one.
  The kit skill `verify-on-other-systems` gives the skellycam check name `<label>:usb3-trial` as its example; a
  kit change can make the example a placeholder.
- **The older `pre-commit-hooks`.** `.pre-commit-config.yaml` keeps `check-yaml` and `trailing-whitespace` from
  `pre-commit-hooks` v2.3.0, which is old. On 2026-11-21, 41 tracked text files had trailing whitespace, so
  `pre-commit run --all-files` changes them. The hook changes only the files of a commit. The user decides to update
  the hooks and to clean the files ([ADR-0001](entries/0001-decision-log-agents-md-and-private-data.md)).
- **One player for all files** ([ADR-42TW](entries/42TW-freemocap-ui-takes-the-skellycam-player-as-a-checked-copy.md)).
  The `<video>` player of freemocap-ui stays for the older recordings and the imported mp4 files. The copy of the
  skellycam player in `freemocap-ui/src/player/` is for the preview tile and the new recordings. To use one player for
  all files, the player of skellycam must read the older files. This work depends on the legacy reader of skellycam.
- **Release notes: the whole-body model** ([ADR-77EQ](entries/77EQ-rtmpose-pipeline-choice-and-the-quick-check-runs-default.md)).
  The release notes of the prerelease must say: the default whole-body model is again the old default size (RTMW-l,
  256x192 input); "High res" is a choice of pipeline (384x288 input) with its own model files; a saved model choice
  is ignored and gives Default. The owner agreed.
- **The RTMPose pipeline choice** ([ADR-77EQ](entries/77EQ-rtmpose-pipeline-choice-and-the-quick-check-runs-default.md)).
  `[NV]`: both pipelines in a real run on the development system; High res on a GPU execution provider.
- **The model file download** ([ADR-4YW3](entries/4YW3-model-file-download-from-the-pipeline-row.md)). `[NV]`: a real download through the routes and the UI of freemocap;
  the absent state on a real system.
- **The text for absent model files at a start** ([ADR-V7Y4](entries/V7Y4-user-text-when-model-files-are-absent-at-a-start.md)).
  `[NV]`: the text in the real app, for realtime and posthoc.
- **A prompt at the first start for model files** ([ADR-4YW3](entries/4YW3-model-file-download-from-the-pipeline-row.md); skellytracker ADR-S4T7 item 8). It is not built. The owner
  decides it.
- **Training-data licences of the model files** ([ADR-4YW3](entries/4YW3-model-file-download-from-the-pipeline-row.md)). The sidecars of skellytracker list the licences of the training
  data. `rtmw-wholebody133.yaml` lists PoseTrack18 with CC BY-NC 4.0 and some datasets with `unknown`. The plan carries
  only the licence id of the model. The owner decides what the app shows about them for the release.

## Certification

The certification decisions are the rows from
[ADR-4TK3](entries/4TK3-certification-work-division-run-order-and-platforms.md) to
[ADR-BMA1](entries/BMA1-windows-ml-ep-pack-install-and-remove.md) of the Active table, and freemocap-ui
[ADR-JDH9](../freemocap-ui/decisions/entries/JDH9-certification-dialog-layout-and-owner-texts.md). The
[checkpoint](../current-work-plans/02-pipeline/ep-certification-integration.md) holds their history and the build
records.

### Questions for the owner

- **Reason sentences.** The owner has not reviewed the wording of these `REASON_TEXT` sentences in
  `freemocap-ui/src/services/server/execution-providers.ts`: `models-missing`, `test-media-missing`, `over-budget`,
  `video-not-passed`, `cpu-reference-missing`, `bad-hash`, `recording-missing`, `ep-not-passed`, `not-installed`,
  `cancelled`, `interrupted`, `reason-lost`, `realtime-session`, `package-not-removed`, `package-name-mismatch`,
  `package-unknown`, `record-refused`, `thread-not-started` and `package-in-use`
  ([ADR-NG3E](entries/NG3E-user-facing-wording-of-certification.md)).
- **Q80, `error`.** A start check whose freemocap `certify()` raises (`error`) writes the crash marker like a `fail`,
  with the exception class as `crashed` (the coordinator's reading, built in `e9576021`). The owner must confirm
  it ([ADR-YZC3](entries/YZC3-start-check-required-run-and-lock.md) item 4).
- **The realtime check.** Four questions ([ADR-WKC0](entries/WKC0-quick-level-budget-and-session-checks.md)): must
  it also run when the post-hoc check used most of the budget on a slow system (today `over-budget`)? Is
  `REALTIME_TRACKED` 3 enough "run"? Can the aggregator read the latest calibration file of the person in the
  check? Is the wording of its reason sentence right?
- **Setups.** Since format 1.8.0 the app must ask a setup question for each setup of a plan (spec 2.6). The app
  asks none, and no package plan lists a setup today. `REASON_TEXT` has no sentence for `not-selected`. The owner
  writes the texts when a package gets a setup ([ADR-8BP8](entries/8BP8-report-file-and-format-1-10-0.md)).
- **Test media in a crash record.** A crash record lists no frames for a cancelled `posthoc-session`, because its
  progress cannot tell if the session had started. A cancel while the session ran lists them.
- **Blender at level quick.** Since format 1.6.0 a missing Blender is `not-run` with `not-installed` at level quick.
  Before, it was `record-only` with `not-found`. The owner must confirm it.
- **The pair quick check** passes no shared test media folder. skellytracker then reads its own file.
- **The time of a combined file.** The file takes the earliest `created_utc`. For reports of several runs, the owner
  or the skellycertify spec decides.
- **The lock of the start check.** Decision 14 of the owner keeps the server connection panel, the log terminal
  and the Electron menu usable during the lock. Two later changes of the coordinator are not confirmed: the
  full-window layer of the required dialog takes each pointer event, also over the connection panel and the log
  terminal; and the renderer ignores the Electron menu actions while `appLocked`. The owner must choose
  ([ADR-YZC3](entries/YZC3-start-check-required-run-and-lock.md) item 5).
- **Q60 and Q70** are open. The checkpoint does not record their text.
- **Duties from the overlap list of skellycam**, accepted by the coordinator only: ask for the macOS camera
  permission before the run; show "Camera <name>: wedged, please replug" from a `cleanup` row `release:<camera>`.
  Neither is built. An open camera group refuses the check ([ADR-7RFY](entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md)).
- **Test isolation.** The owner decides items 2 to 6 of
  [ADR-ENY6](entries/ENY6-test-isolation-for-certification.md).
- **Smaller choices of the sessions.** The name `FREEMOCAP_TEST_MEDIA_DIR`; the value 300 of `BENCHMARK_FRAMES`,
  which the session set after its measurement as the owner directed; the full-level rule that only a crashed
  `:probe` or `:video` check fails its pair.
- **A left-out report stays pending** ([ADR-4ZPY](entries/4ZPY-hand-in-leaves-out-a-refused-report.md)). Each
  later hand-in shows its line again, and the button suffix counts it until a package fixes its report. The owner
  decides a remedy. The smallest remedy: the server leaves such a report out of `pending_reports` of the
  `certification` state, so the suffix and the count do not show it.

### Not built

- **Zero-copy frames (after the 2.0.0 release; owner, 2026-12-02: freemocap must not copy frames at all).** Each
  processed group frame costs 3 payload copies for each camera: the camera node, the skeleton inference node and the
  preview each call `read()` of `FrameRingReader`, which copies. The aggregator makes 1 or 2
  more copies that it does not use, because the public probe gives the newest frame number only with a frame
  (`read_after` in `freemocap/core/pipeline/realtime/frame_rings.py`). Measured on a 352 kB JPEG of 1080p: 96 µs
  for one copy with its CRC. The work needs a read of skellycam that gives a view and not a copy, and a call that
  gives the newest frame number from the ring header only.
- **Hands-only pipeline** ([ADR-J8XF](entries/J8XF-hands-only-realtime-pipeline.md)). The realtime
  choice "Hands only (MediaPipe)" is built. Not done:
  - the parameters of the node `associate` for stable hands that are large in the image (owner, deferred; the
    built-in pipeline runs as it is);
  - the e2e test `test_hands_only_realtime_reconstruction` did not run: it needs the prepared reference recordings,
    which were not on the machine on 2026-12-02;
  - nothing goes to a recording. A posthoc hands-only path does not exist;
  - two hands of one side can swap when both tracks break in the same frame.
- **Migration to the new skellycam.** freemocap installs the new skellycam
  ([ADR-7RFY](entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md)) and reads its frame rings. The fast suite passes. Not done:
  - the first run with real cameras (2026-12-02, skellycam `ecd397795`, skellytracker `899b52f3`) found these faults
    of freemocap:
    - the error text of a worker reaches the UI only through the log stream. The state has no channel for it, so
      the UI shows "<node> exited with code 1";
    - a recording with no processing leaves a `.processing.lock` file of 0 bytes in its folder;
  - the second run with real cameras (2026-12-02) found these faults:
    - at each start of realtime processing, blocks of the server event loop stall the preview. The block of the
      stream composition rebuild (about 0.75 s) is repaired. The start of the tracker pipeline in a thread of the
      server process blocks it two more times, for about 1.0 s and 1.35 s. skellytracker ADR-MTC2
      measured `start_pipeline`: it takes 2.59 to 3.00 s and stops the other threads of its process for 2.25 to
      2.63 s in three gaps (1.03 to 1.32 s, 1.00 to 1.10 s and about 0.2 s). The probable cause is the build of the
      two model sessions, which holds the global interpreter lock (inferred, not profiled). skellytracker cannot
      repair it with a thread. These two blocks are not repaired. The owner must choose: a separate process for the
      start, or a load before the pipeline goes live;
    - the time from the click to the first pipeline frame is 8.0 to 9.0 s under machine load. The first inference
      is not the cause: on JPEG frames it stops the other threads for about 0.2 s more (skellytracker ADR-MTC2);
    - after an untick and a tick of one camera, a start of realtime processing failed with LAPPED reads. The reads
      by group frame of [ADR-0QFM](entries/0QFM-realtime-reads-by-group-frame-ring-generation-and-close-result.md)
      repair it. Not run with real cameras: an untick, a tick, then a start must track all cameras;
    - at each start, the first read of the skeleton inference node can give LAPPED (DEBUG), then it recovers.
      Probable cause (inferred): its first request waits in its queue while the node starts;
  - the reader of the new take for the posthoc pipelines and the playback bundle, which skellycam will give.
    With it: upright reads and no v2 alpha code ([ADR-VW2S](entries/VW2S-upright-images-for-calibration-and-tracking-and-no-v2-alpha-takes.md));
  - a camera restart ends realtime processing until the user starts it again (owner, 2026-12-02). An automatic
    rebuild on a change of `ring_generation` is possible;
  - the camera-only preview of `websocket_server.py` uses `ring_readers` of the group. The host rule of skellycam
    will forbid it. It must attach its own readers;
  - frames with one group frame number are not from one instant. They can be one frame period apart, and two for a
    camera whose frames Quick Sync encodes. freemocap triangulates them as one instant. skellycam asks the owner to
    publish the offset of each camera or to remove the hold of the encoder;
  - the charuco recorder node keeps its observations by the group frame number. A take row does not have that
    number. It must keep them by camera and `source_frame_number`, which each ring read and each row of the timing
    file of a take have;
  - the camera rows ([ADR-R5WP](entries/R5WP-camera-rows-follow-the-skellycam-ui.md)): the UI does not close all cameras and connect again
    when skellycam leaves cameras out (`cameras_left_out`, more than 4 new cameras), as the UI of skellycam does;
    a tick sends nothing when the auto-apply switch is off, and the UI of skellycam always sends;
  - `stop_recording_all` gives the `RecordingInfo` of the start, until skellycam gives a typed stop result;
  - `contracts/openapi.json` of `packages/freemocap-client` is behind the app: a full refresh brings 3 new routes
    and 8 changed schemas of skellycam, and each needs an entry in the operations ledger;
  - `test_pipeline_timing.py::test_maybe_flush_publishes_and_clears` failed one time in a full run and passed
    alone (a timing race of a queue).
- **skellycam's part** ([ADR-7RFY](entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md)) is built.
  Not done:
  - the first start check with real cameras (owner), and a green skellycam commit (4TK3 item 8);
  - the check at the first open of an unchecked camera (6YY0 item 8); the questions after the run (`answers`);
  - the owner decides the kill of the server after `CAMERA_CANCEL_GRACE_SECONDS`;
  - `hung_camera_ids` of skellycam is a candidate for its host API list; the owner decides
    ([ADR-D5NG](entries/D5NG-camera-safety-around-a-check.md));
  - the certify child forks on Linux; only its children use `spawn` [NV];
  - the texts of the reasons `not-built` and `cameras-busy`.
- **Passive record** (evidence from normal use). The owner wants it in the pre-release. freemocap's part (the opt-in
  question, the run at idle after a recording, the idle notice) waits until skellycertify defines the record and
  skellytracker has an interface. The disagreement warning with the CPU re-run waits for it too.
- **The skipped pairs line.** A line of the report that names the pairs that the quick level skipped because they
  hold a reviewed pass. It needs skellytracker to write them.
- **Installer for isolated systems** (model files inside it). The owner runs a separate session for it, before the
  release.
- **Frozen build.** The start mode `--certify-realtime`, `sys.executable`, the stdin pipe and `PeekNamedPipe` are not
  tested in a frozen build. A frozen build from editable sibling installs does not start (skellycam and skellylogs
  are not visible to PyInstaller); this blocks release builds
  ([ADR-NAN5](entries/NAN5-build-identity-by-the-shared-tree-rule.md)).
- **Linux and macOS.** No run. Not covered: the `select` branch of the realtime stop, `coreml` in the full benchmark
  pairs, a `coreml` pair failure after a crash. Linux runs the check with the `fork` start method until the
  `ManagedProcess` of skellycam takes a context. [NV] on Linux and macOS: the git read of a checkout, the kill of
  its process tree and the time of its calls ([ADR-NAN5](entries/NAN5-build-identity-by-the-shared-tree-rule.md)).
- **The tree rule of the kit** ([ADR-NAN5](entries/NAN5-build-identity-by-the-shared-tree-rule.md),
  [ADR-S7CX](entries/S7CX-tree-rule-version-2-and-gitignore.md)). The CI build
  sets `BUILD_TREE_MODIFIED` from `git status --untracked-files=no`, not by the rule, and writes no `tree_rule`.
  The owner checks the classes of the module logs and the UI build output.
- **Real runs.** The end of the relay test mode (owner). A whole full benchmark in the real
  window with a real download. A Windows ML install, cancel and remove on Windows 11 with an AMD GPU. A real crash.
  The manual checklists of the checkpoint. A shutdown measurement with cameras, to set `SHUTDOWN_GRACE_MS`
  ([ADR-FS1H](entries/FS1H-exit-notice-and-shutdown.md)).
- **Requests to other sessions.** skellycertify: the section 9 row of freemocap must name `freemocap.certify` and the
  option `blender_exe_path`. skellytracker: the install state of a field-test pack; a public record of the test media
  (freemocap uses `frames_record`); public calls for the internals that freemocap imports
  (`core.eps.certification`, `core.eps.evidence.gpu_id`, `core.system.host`, `core.eps.install` and `remove`).
- **Intel Mac.** The owner left it out of the PR to `development`
  ([ADR-2VH5](entries/2VH5-pr-target-development-and-one-pr-for-the-sidecar-branch.md)); upstream has it, not
  validated. A review on 2026-12-03 (PyPI wheel lists, a uv 0.13.7 resolve of the third-party packages) found: it
  can come back on CPU only, with no MediaPipe, on macOS 15 or later, with the Intel pins onnxruntime 1.23.2,
  numba 0.62.1, numpy 2.3.5 and cbor2 5.7.1. First step: skellytracker must reverse its rule "no Intel Mac"
  (its `pyproject.toml` environments and their test). Then freemocap needs the markers, a CI job on the Intel pin
  set, the Intel build row, one update file for two Mac architectures and a certify check that runs numba in the
  bundle. [NV]: each fact about a run on an Intel Mac.
