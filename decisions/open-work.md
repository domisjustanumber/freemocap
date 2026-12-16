# Open work

This file holds the open work of the [decision log](README.md). Read the items that apply to your
task. Delete an item when its work is done. The PR that closes an item records the result.

- **Private data.** `tools/check_private_data.py` passes (2026-12-04). Two sources stay
  ([ADR-0001](entries/0001-decision-log-agents-md-and-private-data.md)). The source in `freemocap/` is in the
  [open work of `freemocap/`](../freemocap/decisions/open-work.md). The other source: the example of
  `StartRecordingRequest` in `../skellycam/skellycam/api/http/cameras/camera_router.py` gives a
  user-folder path. `openapi.json` holds a redacted copy; a refresh keeps each existing example. Give the example
  a fixed `~/skellycam_data/...` string in skellycam.
- **An example of the kit** ([ADR-J18H](entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md)).
  The kit skill `verify-on-other-systems` gives the skellycam check name `<label>:usb3-trial` as its example; a
  kit change can make the example a placeholder.
- **The older `pre-commit-hooks`.** `.pre-commit-config.yaml` keeps `check-yaml` and `trailing-whitespace` from
  `pre-commit-hooks` v2.3.0, which is old. On 2026-11-21, 41 tracked text files had trailing whitespace, so
  `pre-commit run --all-files` changes them. The hook changes only the files of a commit. The user decides to update
  the hooks and to clean the files ([ADR-0001](entries/0001-decision-log-agents-md-and-private-data.md)).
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
- **Move all charuco work into skellytracker** (owner, 2026-12-15). Today the camera node of freemocap decodes the
  JPEG (`upright_bgr`) for the charuco detector of skellytracker, and skellytracker decodes it again for the body
  model. First step: the detector takes a JPEG and its rotation (`skellytracker/core/decode/cpu.py`). Not decided: which
  board code of freemocap moves. Give it to the next skellytracker session, with "Moving or still" of the
  [open work of `freemocap-ui/`](../freemocap-ui/decisions/open-work.md).
- **Left-out cameras** ([ADR-GKX4](entries/GKX4-a-calibration-leaves-out-a-camera-that-sees-too-little-of-the-board.md),
  [ADR-W99Y](entries/W99Y-3d-uses-the-calibrated-cameras-and-ignores-the-others.md)). [NV]: the warnings of a
  calibration recording with a real board, and live 3D with a left-out camera.
- **The shared packages of SkellyCam** ([ADR-9KFC](entries/9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md)).
  Not done: `certify`, the one pin and the Python module list.
- **The `cameras` switch with real cameras** ([ADR-RS8B](entries/RS8B-freemocap-takes-the-camera-screens-of-skellycam-cameras.md)).
  Not verified `[NV]`: the touch zoom of a live and a playback tile, and the apply limit of 120 s with real cameras.

## Certification

The [certification spec](../current-work-plans/02-pipeline/certification.md) states the certification rules in force
([ADR-M8EC](entries/M8EC-certification-spec-is-a-normative-document.md)). The
[checkpoint](../current-work-plans/02-pipeline/ep-certification-integration.md) holds the history and the build
records.

### Not built

- **What the dialog shows during a lock**
  ([ADR-X7JD](entries/X7JD-menu-actions-locked-during-the-certification-locks.md),
  [The locks](../current-work-plans/02-pipeline/certification.md#the-locks)). The lock, "failed", "hung" and "server
  stopped" are built ([ADR-3YWF](entries/3YWF-certification-dialog-shows-hung-and-server-stopped.md)). Not done:
  - the close of the app stops only a server that the app launched. A start of the app connects to a server that
    still answers on the port, also to a hung one.
- **The gate of an unchecked camera model**
  ([ADR-E9BT](entries/E9BT-the-pop-up-of-an-unchecked-camera-model.md)). It is built. The tests run the real gate of
  skellycam with a stand-in detection. Not done:
  - `[NV]`: the pop-up in the real app with a real unchecked camera, and a "Check now" with a real camera check.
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
  - the first run with real cameras (2026-12-02, skellycam `ecd397795`, skellytracker `899b52f3`) found this fault
    of freemocap: the error text of a worker reaches the UI only through the log stream. The state has no channel
    for it, so the UI shows "<node> exited with code 1";
  - the second run with real cameras (2026-12-02) found these faults:
    - at each start of realtime processing, blocks of the server event loop stall the preview. The block of the
      stream composition rebuild (about 0.75 s) is repaired. The start of the tracker pipeline in a thread of the
      server process blocks it two more times, for about 1.0 s and 1.35 s. skellytracker ADR-MTC2
      measured `start_pipeline`: it takes 2.59 to 3.00 s and stops the other threads of its process for 2.25 to
      2.63 s in three gaps (1.03 to 1.32 s, 1.00 to 1.10 s and about 0.2 s). The probable cause is the build of the
      two model sessions, which holds the global interpreter lock (inferred, not profiled). skellytracker cannot
      repair it with a thread. These two blocks are not repaired. The owner approved the repair on 2026-12-03: the
      realtime skeleton inference step runs in its own process. It adds no frame copy. The tracking starts about
      1.5 s later. No process stays warm between starts. On 2026-12-04 the owner deferred the build until after the
      usable v2.0.0 prerelease. Do not start it before the owner says so. The design needs no new approval. The
      build needs a decision entry;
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
  - frames with one group frame number are not from one instant. They can be one frame period apart, and two for a
    camera whose frames Quick Sync encodes. freemocap triangulates them as one instant. skellycam asks the owner to
    publish the offset of each camera or to remove the hold of the encoder;
  - `contracts/openapi.json` of `packages/freemocap-client` is behind the app: a full refresh brings 3 new routes
    and 8 changed schemas of skellycam, and each needs an entry in the operations ledger;
  - the review of each test stand-in for skellycam against the current skellycam API, and an update of each one: the
    stand-in camera group `freemocap/system/certify/stand_in_cameras.py`, `camera_certify_refused` of
    `freemocap/tests/conftest.py` and the other skellycam fakes in `freemocap/tests/`. It is part of the switch
    to the package `cameras` (owner, 2026-12-15);
  - the items of one module are in the open work of
    [`freemocap/`](../freemocap/decisions/open-work.md) and [`freemocap-ui/`](../freemocap-ui/decisions/open-work.md).
- **skellycam's part** ([ADR-7RFY](entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md)) is built.
  Not done:
  - the first start check with real cameras (owner);
  - the check at the first open of an unchecked camera (6YY0 item 8); the questions after the run (`answers`);
  - the owner decides the kill of the server after `CAMERA_CANCEL_GRACE_SECONDS`;
  - `hung_camera_ids` of skellycam is a candidate for its host API list; the owner decides
    ([ADR-D5NG](entries/D5NG-camera-safety-around-a-check.md));
  - the certify child forks on Linux; only its children use `spawn` [NV];
  - the request for the macOS camera permission before a run. Build it when skellycam has a native macOS backend.
    Today certify tests nothing on macOS ([ADR-4MF1](entries/4MF1-owner-answers-to-the-certification-questions.md) item 7).
- **Setups** ([ADR-8BP8](entries/8BP8-report-file-and-format-1-10-0.md), [ADR-4MF1](entries/4MF1-owner-answers-to-the-certification-questions.md) item 3). Since format 1.8.0 the app
  must ask a setup question for each setup of a plan (spec 2.6). The app asks none, and no package plan lists a setup
  today. The owner writes the texts when a package first gets a setup.
- **Passive record** (evidence from normal use). The owner wants it in the pre-release. freemocap's part (the opt-in
  question, the run at idle after a recording, the idle notice) waits until skellycertify defines the record and
  skellytracker has an interface. The disagreement warning with the CPU re-run waits for it too.
- **The skipped pairs line.** A line of the report that names the pairs that the quick level skipped because they
  hold a reviewed pass. It needs skellytracker to write them.
- **Installers.** The state, the tested repairs and the order of work are in
  [installer builds](../current-work-plans/installer-builds.md), also for isolated systems (model files inside).
- **Frozen build.** The start mode `--certify-realtime`, `sys.executable`, the stdin pipe and `PeekNamedPipe` are not
  tested in a frozen build. A frozen build from editable sibling installs does not start (skellycam and skellylogs
  are not visible to PyInstaller); this blocks release builds
  ([ADR-NAN5](entries/NAN5-build-identity-by-the-shared-tree-rule.md)).
- **The tree check of an installed build** ([ADR-TV0V](entries/TV0V-modified-code-standard-of-format-1-11-0-in-freemocap.md)).
  Part 4 of skellycertify ADR-BDJ3 is not built: `tree_check` `record` (the files of a wheel against its `RECORD`) and
  `manifest` (the files of a frozen bundle against a hash manifest of the build), for freemocap and its siblings. Until
  then an installed or frozen build is a record only (`tree-not-checked`, `dependency-modified`).
  The owner decided on 2026-12-09: the FreeMoCap bundle has one manifest and one check, owned by freemocap, for
  freemocap and for each sibling in the bundle. Open: how the report of a sibling in a FreeMoCap run gets its
  `tree_check` (with skellycam and skellycertify, after the end-to-end test of the owner).
- **Linux and macOS.** No run. Not covered: the `select` branch of the realtime stop, `coreml` in the full benchmark
  pairs, a `coreml` pair failure after a crash. Linux runs the check with the `fork` start method until the
  `ManagedProcess` of skellycam takes a context. [NV] on Linux and macOS: the git read of a checkout, the kill of
  its process tree and the time of its calls ([ADR-NAN5](entries/NAN5-build-identity-by-the-shared-tree-rule.md)).
- **The tree rule of the kit** ([ADR-NAN5](entries/NAN5-build-identity-by-the-shared-tree-rule.md),
  [ADR-S7CX](entries/S7CX-tree-rule-version-2-and-gitignore.md)). The CI build
  sets `BUILD_TREE_MODIFIED` from `git status --untracked-files=no`, not by the rule, and writes no `tree_rule`.
  The owner checks the classes of the module logs and the UI build output.
- **The relay address for the release** ([ADR-00BA](entries/00BA-certify-relay-address-from-a-variable-or-an-ignored-file.md)).
  Before the release, set the repository variable `CERTIFY_RELAY_URL` on the repository that builds the official
  installers. Without it, the official installers file nothing through the relay.
- **A central off switch of the relay** ([ADR-00BA](entries/00BA-certify-relay-address-from-a-variable-or-an-ignored-file.md)).
  The owner wants the relay worker to answer `GET /health` with `enabled: false` as a central off switch (option C).
  The work is in skellycertify. When the relay is deployed, freemocap asks skellycertify for it. The app already
  obeys `enabled: false` ([Hand-in](../current-work-plans/02-pipeline/certification.md#hand-in) item 9).
- **Real runs.** The end of the relay test mode (owner). A whole full benchmark in the real
  window with a real download. A Windows ML install, cancel and remove on Windows 11 with an AMD GPU. A real crash.
  The manual checklists of the checkpoint. A shutdown measurement with cameras, to set `SHUTDOWN_GRACE_MS`
  ([ADR-FS1H](entries/FS1H-exit-notice-and-shutdown.md)).
- **Lock key** ([ADR-KW7P](entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md), [ADR-QF5F](entries/QF5F-start-check-platform-from-skellycam-platform-key.md)). An old Linux record with
  `-` in `VERSION_ID` locks one time. [NV] on Linux and macOS: the lock key of skellycam equals `host.os.key` of the
  report writer.
- **Format 1.13.0** ([ADR-EQ0E](entries/EQ0E-format-1-13-0-platform-item-failure-facts-log-windows-and-templates.md)).
  Before a release hands in a report, the relay must accept the groups `platform`, `codec` and `usb-controller`; it
  refuses them today. No pushed skellylogs has `LogWindow`, so a run writes no log window, and its tests skip.
  [NV] on Linux and macOS: the OS key and `distro`.
- **Requests to other sessions.** skellytracker: the install state of a field-test pack; a public record of the test media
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
- **Annotated videos.** The freemocap team must decide when a run records annotated videos and how playback shows
  them. Today each run writes them by default. "Annotated" plays the files of the chosen run
  ([ADR-G859](entries/G859-annotated-shows-the-files-of-the-chosen-run.md)). A processed take opens in "Annotated".
  Do not build a change until the team decides.
