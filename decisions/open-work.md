# Open work

This file holds the open work of the [decision log](README.md). Read the items that apply to your
task. Delete an item when its work is done. The PR that closes an item records the result.

- **Private data in tracked files.** On 2026-11-21, `tools/check_private_data.py` reported 18
  findings on `sidecar-implementation` after the kit merge. The merge follow-up replaced the
  user-folder paths in two plan documents and in three test literals with `<you>`. It also gave the
  OpenAPI request examples of `freemocap/system/default_paths.py` (`FREEMOCAP_TEST_DATA_EXAMPLE`) a
  fixed `~/freemocap_data/...` string, and regenerated the client contract. 7 findings stay. Thus
  `test_repository_has_no_private_data`, the `private-data` hook and the doc-checks workflow fail.
  The user decides each redaction. Git history keeps the old text
  ([ADR-0001](entries/0001-decision-log-agents-md-and-private-data.md)).
  - `freemocap-ui/src/hooks/floatingOnboarding.tsx:1` and `useDraggableTooltips.tsx:1`: the
    personal email address of a contributor in the author comment. Remove the address and keep the
    name, or use the GitHub noreply address of the contributor.
  - `packages/freemocap-client/contracts/openapi.json:3711`: a user-folder path in the example of
    `StartRecordingRequest`. Its source is in `../skellycam/skellycam/api/http/cameras/camera_router.py`.
    Give that example a fixed `~/skellycam_data/...` string in skellycam. Then delete this example
    from `openapi.json`, run `uv run python packages/freemocap-client/tools/refresh-openapi.py` and
    run `npm run generate` in `packages/freemocap-client`. The refresh keeps each existing example,
    so it does not replace the old value by itself.
  - `packages/freemocap-client/tests/socket.test.mjs:57` and
    `freemocap-ui/src/services/server/certification-hand-in.test.ts:34`: a private IP address in a
    test fake. Each test needs only a host that is not local. Use a documentation address of RFC
    5737, for example `192.0.2.20`.
  - `freemocap/tests/test_certify_report_file.py:297,335`: an invented user name in a user-folder
    path. The scrubber test and the relay rule 1 test need a path of that form, so `<you>` changes
    what they test. The tool has no allow mechanism for a test fixture. Ask the kit maintainers for
    one (they sync the tool from skellytracker), or accept these two findings.
  - `freemocap/api/http/blender/blender_router.py:68`: `ExportToBlenderRequest` uses
    `FREEMOCAP_TEST_DATA_PATH` as a real field default. The check does not report it, and the
    contract does not hold this request now. A later contract refresh can write a user-folder path
    from it. The user decides the default.
- **The kit copy of `tools/check_private_data.py` differs.** This copy also skips
  `package-lock.json`, `npm-shrinkwrap.json` and `pnpm-lock.yaml`, because these files hold the
  email addresses of third-party package authors. Send the change to the kit maintainers, who sync
  the tool from skellytracker
  ([ADR-0001](entries/0001-decision-log-agents-md-and-private-data.md)).
- **The hooks are not installed.** `pyproject.toml` lists `pre-commit==4.7.0` in the `dev` group,
  and `uv run pre-commit install` works. On 2026-11-21, nobody ran it, because the private-data
  findings above stay and the `private-data` hook then stops each commit. Run it when
  `tools/check_private_data.py` passes. It writes the hooks to the hooks folder that all worktrees
  of a clone share
  ([ADR-0001](entries/0001-decision-log-agents-md-and-private-data.md)).
- **The older `pre-commit-hooks`.** On 2026-11-21, the user decided to remove the `black` hook, and
  the kit PR removed it.
  `.pre-commit-config.yaml` keeps `check-yaml` and `trailing-whitespace` from `pre-commit-hooks`
  v2.3.0. This version is old. On 2026-11-21, 41 tracked text files on `sidecar-implementation`
  had trailing whitespace, so `pre-commit run --all-files` changes them. The hook changes only the
  files of a commit. The user decides to update the hooks and to clean the files
  ([ADR-0001](entries/0001-decision-log-agents-md-and-private-data.md)).

## Certification

The decisions of the certification work are the rows from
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
- **Q80, `error`.** The coordinator read Q80 so that a start check whose freemocap `certify()` raises (`error`)
  writes the crash marker like a `fail`, with the exception class as `crashed`. It is built (`e9576021`). The owner
  must confirm it ([ADR-YZC3](entries/YZC3-start-check-required-run-and-lock.md) item 4).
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
- **The time of a combined file.** The file takes the earliest `created_utc`. For reports of several runs this is
  the call of the owner or a question for the skellycertify spec.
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
- **Texts not confirmed.** The close message box and the `camera-not-responding` sentence
  ([ADR-D5NG](entries/D5NG-camera-safety-around-a-check.md)); "You can also use the issue form." of a kept file
  ([ADR-5BZG](entries/5BZG-hand-in-offered-file-network-fallback-first-send-and-public-fork.md)).

### Not built

- **Zero-copy frames (after the 2.0.0 release; owner, 2026-12-02: freemocap must not copy frames at all).** Today
  each processed group frame costs 3 payload copies for each camera: the camera node, the skeleton inference node
  and the preview each call `read()` of `FrameRingReader`, which copies the payload. The aggregator makes 1 or 2
  more copies that it does not use, because the public probe gives the newest frame number only with a frame
  (`read_after` in `freemocap/core/pipeline/realtime/frame_rings.py`). Measured on a 352 kB JPEG of 1080p: 96 µs
  for one copy with its CRC. The work needs a read of skellycam that gives a view and not a copy, and a call that
  gives the newest frame number from the ring header only.
- **Hands-only pipeline** ([ADR-J8XF](entries/J8XF-hands-only-realtime-pipeline.md)). The realtime
  choice "Hands only (MediaPipe)" is built. Not done:
  - which parameters of the node `associate` give stable hands on hands that are large in the image (owner,
    deferred). The built-in pipeline runs as it is;
  - no run with real cameras and no real hands. The e2e test `test_hands_only_realtime_reconstruction` needs the
    prepared reference recordings, which were not on the machine on 2026-12-02. It did not run;
  - nothing goes to a recording. A posthoc hands-only path does not exist;
  - two hands of one side can swap when both tracks break in the same frame.
- **Migration to the new skellycam.** freemocap installs the new skellycam
  ([ADR-7RFY](entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md)) and reads its frame rings. The fast suite passes. Not done:
  - the first run with real cameras passed on 2026-12-02 (3 cameras, preview, realtime processing, one recording,
    skellycam `ecd397795`, skellytracker `899b52f3`). Nobody was in view, so it did not check a skeleton. It found
    these faults of freemocap:
    - virtual cameras, the untick and the stop with no text. These are repaired
      ([ADR-R5WP](entries/R5WP-camera-rows-follow-the-skellycam-ui.md));
    - the error text of a worker reaches the UI only through the log stream. The state has no channel for it, so
      the UI shows "<node> exited with code 1";
    - a recording with no processing leaves a `.processing.lock` file of 0 bytes in its folder;
  - the second run with real cameras on 2026-12-02 showed the new camera rows: the virtual cameras, the row of a
    failed camera, the untick that closes a camera, the tick that opens it and the stop text. It found these faults:
    - at each start of realtime processing, three blocks of the server event loop stall the preview. The rebuild
      of the stream composition blocked it for about 0.75 s. This is repaired: the skeleton set builds in a worker
      thread, and the default set and the pipeline set both stay in memory. The start of the tracker pipeline in a
      thread of the server process blocks it two more times, for about 1.0 s and 1.35 s. skellytracker ADR-MTC2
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
  - the play of a new take in the UI with the player engine of skellycam, as a shared package;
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
  - a skellycam module from a dev run has `no-commit` until skellycam reads git in a checkout (accepted for the
    prerelease);
  - the certify child forks on Linux; only its children use `spawn` [NV];
  - the texts of the reasons `not-built` and `cameras-busy`; a skellycam report in a report file is not tested.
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
  ([ADR-FJ53](entries/FJ53-build-identity-from-git-in-a-source-checkout.md)).
- **Linux and macOS.** No run. The `select` branch of the realtime stop, `coreml` in the full benchmark pairs and a
  `coreml` pair failure after a crash are not covered. Linux runs the check with the `fork` start method until the
  `ManagedProcess` of skellycam takes a context. [NV]: the build identity from git in a checkout
  ([ADR-FJ53](entries/FJ53-build-identity-from-git-in-a-source-checkout.md)) on Linux and macOS.
- **The modified-tree rule of the kit.** freemocap uses the one rule of the kit (an unknown untracked file counts;
  classes A and B) when the kit has the list and its test cases. A new entry then supersedes "untracked files do not
  count" of [ADR-FJ53](entries/FJ53-build-identity-from-git-in-a-source-checkout.md).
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
