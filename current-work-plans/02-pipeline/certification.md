# Certification

**Status:** normative document ([ADR-M8EC](../../decisions/entries/M8EC-certification-spec-is-a-normative-document.md)).
This document states the certification rules of freemocap that are in force. Each section cites the entries that
the rules come from. Where a later entry changed an earlier rule or made an exception to it, this document states the
merged rule one time. A rule that two entries state in conflict is marked "Not decided". The skellycertify report format is the authority for the format of a report. The
[checkpoint](ep-certification-integration.md) holds the history and the build records. The open questions are in the
[open work](../../decisions/open-work.md#certification).

Terms:

- A **pair** is one execution provider (EP) on one GPU.
- `<base data folder>` is the data folder of freemocap on the server host.
- `[NV]` marks a fact that is not verified.

## Owners and platforms

Origin: [ADR-4TK3](../../decisions/entries/4TK3-certification-work-division-run-order-and-platforms.md) items 1 to 4
and 7.

1. skellytracker owns the EP state, the EP packs, the Windows ML catalog installs, the EP checks, the EP store (local
   passes, failures, its hand-in list, its saved reports), the unclean-exit count, the ONNX Runtime PyInstaller hook,
   the hardware facts and the live metrics.
2. skellycam owns the camera checks and the camera evidence.
3. freemocap owns its own checks, the run of the `certify()` of each package, the merge of the module reports into
   one report file, the local record of a start-check pass, the anonymous ping and all of the UI.
4. skellycertify owns the report format, the reviewer procedure and the relay. It has no shared code package.
5. freemocap has no EP knowledge. It gets each EP fact through the public interface of skellytracker.
   `freemocap/tests/test_no_execution_provider_knowledge.py` checks this. freemocap never edits skellytracker. Each
   change that freemocap needs is a request to the skellytracker session.
6. At level full, skellycam owns the cameras, the recording of camera frames, the disk speed, the take load and the
   CPU use of its own processes. skellytracker owns the EP correctness, the GPU JPEG suite and the inference timing.
   freemocap owns the end-to-end post-hoc run on a known-good recording, the Blender export when Blender is
   installed, the app and install facts, and only the write access to its data folder. No package runs a
   whole-system CPU benchmark. freemocap makes no second recording.
7. The checks of one package must not repeat the work of another package, at each level.
8. All system, platform, hardware and EP validation is done through the certify process in freemocap builds. Thus a
   Linux or macOS certification run needs a freemocap build on that platform. Each platform is validated on its own.
   Linux and macOS do not wait for Windows.

## Levels and run order

Origin: [ADR-4TK3](../../decisions/entries/4TK3-certification-work-division-run-order-and-platforms.md) items 5, 6
and 8, [ADR-YZC3](../../decisions/entries/YZC3-start-check-required-run-and-lock.md) item 3,
[ADR-7RFY](../../decisions/entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) items 1 to 5, 8,
9 and 11, [ADR-6YY0](../../decisions/entries/6YY0-quick-level-budget-session-checks-and-preview-payload.md) items 1
and 2, [ADR-RCP7](../../decisions/entries/RCP7-quick-level-target-time-and-no-skipped-check.md).

1. **skellycam source.** freemocap takes skellycam from the working checkout `../skellycam`, on the skellycam branch
   `dom/native-jpeg`. `[tool.uv.sources]` of `pyproject.toml` names it as an editable path. freemocap does not use
   `../skellycam-sfn26-pins`. When the skellycam session moves its integration work to another folder, the path
   changes to that folder. That change needs no new entry.
2. **Fast suite.** After a change of skellycam or skellytracker, the fast suite of freemocap must pass before a
   certify run and before a push of freemocap.
3. **Contract.** Each package gives `certify(level, progress=None, cancel=None)` and `certify_plan(level)`, as the
   skellycertify report format states. freemocap runs the packages in a `spawn` child process. It sends `progress`
   through a queue and `cancel` as a `multiprocessing.Event`. The certify child sets the start method `spawn` before
   it calls a `certify`, so that the camera processes of skellycam do not start with `fork`.
4. **Run order.** The start check calls `skellycam.certify("quick")` first, then the `certify("quick")` of freemocap,
   then the `certify("quick")` of skellytracker with no EP named. The full benchmark calls skellycam, then
   skellytracker, then freemocap. The plan routes give the plans in the same order.
5. **Providers.** freemocap must use the new skellytracker pipelines, not the legacy pipelines. It runs only on the
   providers that passed the checks of skellytracker.
6. **skellycam's part.** skellycam's part joins only when the skellycam session names a green commit with
   `skellycam.certify`. Until then, freemocap adds no placeholder for it. The skellycam session named commit
   `9915bee66` of the branch `dom/native-jpeg` on 2026-12-04.
7. **Test takes.** `recording_folder` is `<base data folder>/certify` at both levels.
8. **Level quick.** freemocap follows the level quick of skellycertify (skellycertify
   [ADR-M8J1](https://github.com/domisjustanumber/skellycertify/blob/0cd5e8c2a8c2f6ee8b3262f0426033c7b1d5a72e/decisions/entries/M8J1-quick-and-full-levels-defined.md)).
   The whole quick run takes no more than 2 minutes for all packages together. One exception: freemocap never cuts
   the camera close of skellycam, so the start check can take more than 2 minutes. The quick run downloads nothing.
   It must show that a recording, a realtime session and a post-hoc session can each start and run, where a package
   has them.
9. **Shares.** The quick shares are skellycam 30 s and skellytracker 65 s. The part of freemocap has a target of 30 s
   (item 10). skellytracker sets its share in its own repository. freemocap does not pass or assume the share of
   skellytracker. Each row of the check table in the dialog shows the estimate of its own plan
   ([User-facing wording and the dialog](#user-facing-wording-and-the-dialog) item 7,
   [ADR-2CC2](../../decisions/entries/2CC2-run-quick-checks-button-rounded-estimates-and-run-a-full-benchmark.md)).
10. **Target of freemocap** ([ADR-RCP7](../../decisions/entries/RCP7-quick-level-target-time-and-no-skipped-check.md)).
    The target of the quick module of freemocap is 30 s (`QUICK_TARGET_SECONDS` in `freemocap/certification.py`). It
    is a target, not a limit. It is the `seconds_estimate` of the quick plan, and nothing else. The module always runs
    all nine checks. No check is skipped for time, and freemocap gives no `over-budget` at level quick. freemocap
    keeps no time estimate of a single quick check. Each long check keeps its own timeout and ends with `timed-out`
    when it hangs. A run can take a few seconds more than the target. A slower system takes more time, and a faster
    system less. The table gives the measured times. Measure them again when a check changes.

    | Part (2026-12-09, median of 5 runs) | Time |
    |---|---|
    | The git tree read before the first check (a source checkout only) | 3.0 s |
    | `spawn-child` | 0.7 s |
    | `posthoc-session` | 12.2 s |
    | `realtime-session` | 10.6 s |
    | `preview-payload` | 0.4 s |
    | The other five checks | 0.3 s |
    | The whole module: the call `certify("quick")` in a new process | 27.65 s (26.70 to 30.83 s) |

    System: one Windows 11 system with a 20-core Intel desktop CPU, 64 GiB RAM and an NVIDIA RTX 3070, Python
    3.13.18, a source checkout. `[NV]`: a slower system, an installed build and a cold file cache. The entry gives
    the tool and the runs.

## Start check

Origin: [ADR-YZC3](../../decisions/entries/YZC3-start-check-required-run-and-lock.md) items 1 to 6 and 9,
[ADR-6YY0](../../decisions/entries/6YY0-quick-level-budget-session-checks-and-preview-payload.md) item 6,
[ADR-7RFY](../../decisions/entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) item 6,
[ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md),
[ADR-F46B](../../decisions/entries/F46B-the-first-start-window-offers-the-model-files.md),
[ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md).

0. **Platform.** The platform is `host.os.key` of report format 3.10, for example `windows-11-x86_64`. A regular
   system update keeps the platform. A new main OS version or another processor type is a new platform. The function
   `platform_key()` in `skellycam/certify_app/start_check.py` gives it. For freemocap it calls `skellycam.platform_key()` (skellycam
   ADR-99EA, [ADR-QF5F](../../decisions/entries/QF5F-start-check-platform-from-skellycam-platform-key.md)). The versions of the packages are not part of the rule ([ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md)).
1. **Reviewed OS row.** A reviewed row says "this platform is certified for freemocap". The rows are the Python
   value `reviewed_rows` in `freemocap/certify_values.py`, so a frozen build needs no data file. A
   row is `{"platform": <host.os.key>, "kind": "full", "issue", "reviewed"}`. A row with another `kind` does not
   count. A `null` platform matches no row ([ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md)).
2. **Required.** The start check is required when no reviewed row matches this platform,
   `<base data folder>/certify/start-check.json` holds no finished start check of this platform, and a package has a
   check to run. A record of each version counts. A `null` platform matches a record of a `null` platform, so a
   system with an unknown platform is not locked at each start ([ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md)). An unchecked GPU EP alone never makes it
   required.
3. **What it runs.** One click starts it. The packages run in the order of
   [Levels and run order](#levels-and-run-order). The part of skellytracker checks each GPU EP pair with no reviewed
   pass in its bundled evidence, field-test EPs included, and only these pairs.
4. **Record.** At the end of a start check with no `cancelled` row, the check child writes one record to
   `start-check.json`: `{"format": 2, "platform", "finished_utc", "results": [[package, result, reason], ...],
   "versions"}`. Each result of each package counts, `fail`, `error` and `not-run` included. `versions` is a fact
   only. A new record replaces the old record. A crash of the check child, in the part of each package, counts as a
   finished start check: `crash_record.recover` writes the record with the row `[package, "fail", "crashed"]`. A crash
   before the first progress message is in the part of skellycam, and its package is `null`. One reader reads the
   record and the older shape `{"versions", "os", "report" | "crashed"}`. It converts the old `os` to the platform:
   Windows 11 when the build is 22000 or more, else Windows 10; the macOS major; the Linux `ID-VERSION_ID`; the arch
   `amd64` to `x86_64` and `aarch64` to `arm64`. An old `report` is a freemocap pass ([ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md)).
5. **Lock.** See [The locks](#the-locks).
6. **Release.** A start check that ends other than by a cancel releases the app for this server session. The dialog
   then stays open, so that its results show. After a cancel, the app stays locked, also when the own part of
   freemocap passed, because a cancelled run writes no record ([ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md)). A cancel in the part of skellycam skips the later
   packages, and the lock stays. A restart with no record of this platform brings the lock back.
7. **Components.** Above the start check, the dialog shows the content "Download components" of
   [Certify off and component downloads](#certify-off-and-component-downloads) item 2, and `dialogSize` is `lg`
   while it shows. It uses the plan, the consent rule, the routes and the job of the model file download
   ([ADR-4YW3](../../decisions/entries/4YW3-model-file-download-from-the-pipeline-row.md)). Nothing downloads before
   "Download". The content shows while a file is absent, while a download runs, and after a download of this server
   session. The download does not stop the quick check, and an absent file does not refuse it. An install never
   starts a quick check by itself. The shared dialog takes the content through the app value `beforeStartCheck`; an
   app with no model files gives none. A setup command downloads no model file
   ([ADR-F46B](../../decisions/entries/F46B-the-first-start-window-offers-the-model-files.md), [ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md)).

## Level quick: the checks of freemocap

Origin: [ADR-6YY0](../../decisions/entries/6YY0-quick-level-budget-session-checks-and-preview-payload.md) items 3 to
5 and 9, [ADR-YZC3](../../decisions/entries/YZC3-start-check-required-run-and-lock.md) item 8, [ADR-4MF1](../../decisions/entries/4MF1-owner-answers-to-the-certification-questions.md) item 2,
[ADR-H059](../../decisions/entries/H059-full-benchmark-stages-order-measures-and-row-count.md) item 6,
[ADR-RCP7](../../decisions/entries/RCP7-quick-level-target-time-and-no-skipped-check.md),
[ADR-EQ0E](../../decisions/entries/EQ0E-format-1-13-0-platform-item-failure-facts-log-windows-and-templates.md).

1. **Checks.** freemocap has nine quick checks, in this order: `build-identity`, `spawn-child`, `bundle-imports`,
   `data-folder`, `posthoc-session`, `realtime-session`, `preview-payload`, `install-facts` and `blender`. Each check
   always runs. No check is skipped for time
   ([ADR-RCP7](../../decisions/entries/RCP7-quick-level-target-time-and-no-skipped-check.md)). The module
   docstring of `freemocap/certification.py` gives the pass rule, the numbers and the reason codes of each check.
2. **Session checks.** `posthoc-session` and `realtime-session` run the sessions of freemocap in its own processes on
   the bundled frames of skellytracker (`certify_frames`). The two run one after the other. With no model files a
   session check is `not-run` with `models-missing`. `test-media-missing` also gives `not-run`. A
   `not-run` session check never fails the start check.
3. **Realtime in a fresh copy.** `realtime-session` runs in a fresh copy of the app, started only for the check, with
   the bundled frames fed through a stand-in camera group (`freemocap/system/certify/stand_in_cameras.py`). The copy
   starts with `--certify-realtime`, which `run_main` of `freemocap/__main__.py` reads before a server starts. The
   copy starts no HTTP server, opens no port and no camera, starts no Electron and reads no app settings. The guard
   of `PubSubTopicManager.create` stays. The check passes when `REALTIME_TRACKED` (3) frames after frame 0 are
   tracked. One or two tracked frames give `fail` with `untracked`. The check tracks in 2D only and reads no
   calibration (`calibration_cleared`).
4. **Preview payload.** `preview-payload` runs the preview payload builder of the app (`encode_group_payload` in
   `freemocap/core/pipeline/realtime/frame_rings.py`) on `PREVIEW_FRAMES` (10) frame sets of the stand-in camera
   group, read from its ring. It runs two cases: `upright` (the JPEG goes through) and `rotated` (90 degrees: decode,
   turn, encode). For each case it records the median and the maximum of the ms and of the bytes of one frame set. It
   is `record-only` and never fails the system. A median above `PREVIEW_LIMIT_MS` (33.33 ms, one frame period at
   30 fps) gives the reason `over-frame-period`. It gives no projection to other camera counts.
5. **Blender path.** The `blender` check and the Blender export of the full benchmark use the Blender path chosen in
   the Blender settings, else the best guess. `POST /freemocap/certify/start_check` takes the optional body
   `{blenderExePath}` from the UI.
6. **Platform item.** Each run of freemocap, at both levels, writes at most one `platform` item (format 1.13.0, 3.7):
   `{"group": "platform", "name": "FreeMoCap", "device": null}`, first in `summary`. It judges only `spawn-child`,
   `bundle-imports`, `data-folder`, `posthoc-session` and `realtime-session` (`PLATFORM_CHECKS`) of the run: `fail`
   when one failed, else `partial` when one did not run, else `pass`. A run where none of them passed or failed has no
   item. The report of a crash record has no item. `host.os.key` (format 1.13.0, 3.10) is the evidence key of the item.
   The key takes the real CPU architecture (skellytracker's `native_arch`), so Python under Rosetta or on Windows on Arm
   still gives `arm64`. `host.os.arch` stays the architecture of Python.
   freemocap writes no `host.recording_disk`: skellycam measures the disk (owner, Q2).
7. **Failure facts.** A check that fails writes its failure facts in `facts`, never in `numbers` (format 1.13.0, 5.8
   rule 9). A caught error gives `error`, its class name with no message, and `errno` when it has one
   (`error_facts()`), with the reason `raised`. A step of `bundle-imports`, `data-folder` or `recording` gives its
   `stage`. A child process or a fresh copy of the app that crashed gives `exit_code`, and so does the crash record.
   `specs/certify-checks.yaml` lists the `failure_facts` and the `stages` of each check, and a test keeps the list
   equal to the code. A `cleanup` row of a removal that raised is `fail` with `raised` and the facts of the error. A
   `record-only` check that raised (`preview-payload`, `blender`) writes `raised` and its facts in `facts` too, because
   from 1.13.0-alpha.3 a check with a reason can have facts (skellyspecs ADR-9BCA). `raised` is a common code of
   format 5.3, and each reason code is lower case letters, digits and `-` (5.2, `REASON_CODE`).
8. **Templates.** `certify-templates.toml` in the repository root is the template file of freemocap (format 1.13.0,
   5.4; skellyspecs `failure-text.md`, templates format 1.0.0-alpha.2). It has an entry for each code of
   `REASON_TEXTS`, with the same text. `over-frame-period` has only the result `record-only`, because only the
   `record-only` check `preview-payload` writes it, so its entry has no sentences. `raised` is in the common template
   file of skellyspecs, not in freemocap's. The suite
   `certify-reports` of skellyspecs checks the file at the commit of `[tool.skellyspecs]` in `pyproject.toml`, with the
   codes of `tools/certify_reason_codes.py` (`freemocap/tests/test_skellyspecs.py`). skellyspecs is not a dependency (owner, Q10).
9. **Log windows.** Each check that does not pass keeps a log window (owner, Q8 and Q9): the records at WARNING and
   above while it runs, at most the last 200 lines, scrubbed by skellylogs (`LogWindow`, `Scrubber`). A spawn child
   and the fresh copy of the app give their own window back as `log_lines` in their answer. A child that crashed
   gives none. The window goes to `<base data folder>/certify/logs/<report id>/freemocap/<check>.log` only when the
   report goes to the hand-in list, and the windows of the 5 newest reports stay (`write_log_windows()`). A window
   holds the records of each thread of the process, so a check that runs beside the server can hold a warning of the
   server.

## Unchecked EP pairs

Origin: [ADR-WKE6](../../decisions/entries/WKE6-unchecked-pairs-in-the-ep-setting.md).

skellytracker refuses, with no override, a pair with no reviewed row and no local pass, and a pair that failed on this
system (skellytracker ADR-ER5X). The quick check of a pair is the only way in.

1. **Usable.** Only a pass of the whole quick check makes a pair with no reviewed row usable. This applies to each EP,
   `cuda` and `trt-rtx` included. A pass makes the pair usable on this system at once. freemocap takes the usability
   of a pair only from the `DeviceCheck` flags of that pair, never from the EP state alone.
2. **Field-test EPs.** A passed quick check is the opt-in of a field-test EP (`directml`, `amdgpu`, `migraphx`)
   (skellytracker ADR-21BK item 2). freemocap adds no other click. `recommend()` never returns a field-test EP, so
   Auto never uses one.
3. **Menu.** The menu shows an unchecked pair with its marker. A pair that failed on this system stays visible with
   its reason. A choice of either pair opens the quick-check prompt. The Device row marks each GPU with its own state.
   A pair that is not installed, and a field-test pair with no opt-in, stay hidden.
4. **States.** The UI words five states: reviewed has no marker; "passed on this system, not yet reviewed"; "not
   checked on this system"; "check failed on this system"; "exited uncleanly twice". A field-test EP has no marker of
   its own.
5. **Prompt.** The prompt has two choices: "Run quick check" and "Not now". freemocap has no "Do not ask again" and
   does not call `dismiss_certification`.
6. **Selection.** "Not now", a cancel and a failure keep the EP setting as it was. A pass makes the new pair the
   selection. A second choice of the pair asks again.
7. **One pair.** One prompt checks one pair:
   `certify("quick", execution_providers=[key], device=<the GPU of the Device row>, pipeline=<the pipeline>)`.
8. **Auto.** On Auto, the app runs what `recommend()` chose. When a skipped candidate has `needs_check`, a
   non-blocking notice "A faster option needs a quick check on this system" with "Run quick check" shows beside the EP
   setting. The notice has no dismiss. It follows the observation of the server.
9. **Saved pair refused.** A saved pair that skellytracker refuses makes the start fail visibly, with the reason and
   the quick-check offer. The app never switches to the CPU by itself.
10. **Progress.** The progress is the checks done of the total, with a one-off "up to about N seconds". It has no
    countdown.
11. **Result texts.** The six result texts are "Quick check passed", "Quick check failed: <reason>", "Quick check
    cancelled", "Quick check did not run: <reason>", "Quick check stopped unexpectedly" and "Quick check could not
    start: <reason>". Each shows beside the EP until the next check or a change of the selection.
12. **Hard failure.** A non-finite output, a crash, a hang or two unclean exits in a row mark the pair failed on this
    system, and Auto skips it. The EP never changes during a recording.

## Full benchmark

Origin: [ADR-5ZRX](../../decisions/entries/5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md),
[ADR-H059](../../decisions/entries/H059-full-benchmark-stages-order-measures-and-row-count.md),
[ADR-YZC3](../../decisions/entries/YZC3-start-check-required-run-and-lock.md) item 9, [ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md), freemocap
[ADR-Z7EQ](../../freemocap/decisions/entries/Z7EQ-full-benchmark-requests-the-opencv-checks-on-macos-and-linux-only.md).

1. **Name.** The button is "Run a full benchmark". It has the teal style of the other action buttons
   ([ADR-2CC2](../../decisions/entries/2CC2-run-quick-checks-button-rounded-estimates-and-run-a-full-benchmark.md)).
   It runs the full tests of each package.
2. **Offer and gate.** The app offers the full benchmark only after the start check passed. It offers it also from
   the Certification button. It is never required. A reviewed row of this platform, "nothing to check", or the record
   of a finished start check of this platform whose freemocap row is `pass`, of each version, admit it
   (`start_check_needed(full=True)`, [ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md)). `start_required` does not change for this. The server refuses a start
   before that pass with `start-check-not-passed`.
   When reporting is off, the app does not offer it, and its routes answer 409 `reporting-off` ([Hand-in](#hand-in)
   item 10).
3. **Consent step.** Before the run, the dialog shows a consent step in line. It has a table of the downloads (name,
   source host, size and the total), the time estimate of each package, the checkbox "remove benchmark data after a
   successful run", on by default, and Start and Cancel. Nothing downloads before Start.
4. **Downloads guard.** `POST /freemocap/certify/full_benchmark` takes the names of the downloads that the consent step
   listed. When the current plan needs a download that the consent did not list, the server refuses with
   `downloads-changed`. The UI then reads the plan again and shows the new consent step. The guard compares the names
   only. A consent that lists more downloads than the plan needs now is not refused. The UI reads the plan again at
   each opening of the consent step.
5. **Lock.** See [The locks](#the-locks).
6. **Clean-up.** After a successful run with the checkbox on, the clean-up removes what the run downloaded and the
   processing output of the run. It keeps the report, the bundled test images and the files that were in the shared
   test media folder before the run. After a failed or a cancelled run, it removes nothing. A partial or wrong
   download is always deleted. freemocap gets `remove_data` only when each earlier package passed. A reported-only
   failure (item 13) does not stop the clean-up. The start of a run replaces the work folder of an earlier run.
7. **Time.** A full run of about 15 to 25 minutes is accepted. The dialog shows the total from the plans of the
   packages, not a fixed figure.
8. **Result.** The result is one more report in the share list. It is never pruned.
9. **Order of the pairs.** In the part of skellytracker and in the benchmark of freemocap, the pairs run in this
   order: first the unknown providers (no reviewed pass for the provider, the GPU model and the OS in the bundled
   evidence), then the known-fastest, then the CPU as the baseline, then the rest. The known-fastest is the first
   reviewed pair in the `status().eps` order of skellytracker, which is its order of preference (today TensorRT RTX).
10. **Pairs.** A pair runs in the benchmark of freemocap only when its `DeviceCheck.usable` is true after the run of
    skellytracker. Else it is `not-run` with `ep-not-passed`.
11. **Recording and frames.** The benchmark uses the freemocap sample recording (see [Test media](#test-media)). The
    cut copy is in the work folder `<base data folder>/certify/benchmark`. Each pair processes a fixed number of
    frames: `BENCHMARK_FRAMES` (300) of each of the 3 videos, in the codec of the sample.
12. **Measures.** For each stage, the report gives ms/frame with FPS. The numbers come from the `PerformanceReport` of
    the session, read with the code that `freemocap/tools/machine_benchmarks.py` uses. A frame is one synchronized
    frame set. The summary items are the seven stages inference, tracking, triangulation, filtering, reconstruction,
    saving and exports. The one-off session setup is a startup time, not a stage.
13. **Failures.** A provider that fails its probe, video or live check is treated as after a failed quick check: the
    pair is failed on this system. A failed JPEG check (`<label>:jpeg`, `<label>:jpeg:<name>`) and a failed timing row
    (`<label>:pipeline-<n>`) are reported only. They do not change the result of the package. The UI lists them in a
    "Reported only" line. The roll-up check of a pair is `<label>:pair` in a report of format 1.11.0 or later, and
    `<label>` in an earlier report (skellycertify ADR-J96E). freemocap reads both names: for the row of a pair in the
    progress, and for the result of the quick check of one pair ([ADR-TV0V](../../decisions/entries/TV0V-modified-code-standard-of-format-1-11-0-in-freemocap.md)).
14. **Blender.** The Blender export runs one time, on the recording of the first finished pair, and it is timed as its
    own row. It runs only when Blender is already installed. The app never installs Blender for it. With no Blender,
    the check is `not-run` with `not-installed`, and its row reads "Skipped".
15. **Progress.** The progress shows one row for each provider and GPU pair, with its state and a turning icon, and a
    count of the finished checks. It shows no percentage and no time remaining. The rows of each package are under a
    heading with the package name. A row can read "Partly done", "Failed" (also for a crashed check) or "Skipped".
    The rows stay after the run ends, until the next full run starts.
16. **Count.** The count and the total take each row of the `checks` of a package, but no `<check>:exit` row. Thus they
    count a `<label>:jpeg:<name>` row and the `not-run` rows of a pair that cannot run. The total then equals the
    `total` of the plan of each package, which is exact since format 1.10.0 (spec 2.6, skellycertify
    [ADR-ZW66](https://github.com/domisjustanumber/skellycertify/blob/27134868550e17fa6bc5bb4f0f60d5c11852cb73/decisions/entries/ZW66-what-a-check-writes-and-the-aims-of-both-levels.md)).
    `_counted()` of `skellycam/certify_app/quick_check.py` holds the rule.
17. **OpenCV checks.** The full benchmark requests the OpenCV checks of skellycam on macOS and Linux. On Windows it
    does not request them, and only the Media Foundation route runs. The start check never requests them.
    `opencv_checks_requested()` in `freemocap/certification.py` is the one definition. It returns
    `sys.platform != "win32"`. The full benchmark gives its value as `opencv_checks` to
    `skellycam.certify_plan("full", ...)` in `plans` of `freemocap/system/certify/checks.py`. It
    gives the same value to `skellycam.certify("full", ...)` in `full_check_job` of
    `freemocap/system/certify/checks.py`. The plan and the run must agree. The quick calls stay unchanged.
    skellycam ADR-V87Y states the option: `opencv_checks` runs the OpenCV block only at level full. At level quick it has no effect. `[NV]`: the
    behaviour on macOS and Linux. A report of a full benchmark on macOS or Linux must show the rows `opencv:detect`
    and `details.opencv`.

## Busy rule and locks

Origin: [ADR-FG8V](../../decisions/entries/FG8V-busy-rule-and-admission-lock.md),
[ADR-D5NG](../../decisions/entries/D5NG-camera-safety-around-a-check.md) item 2,
[ADR-BMA1](../../decisions/entries/BMA1-windows-ml-ep-pack-install-and-remove.md) item 3,
[ADR-YZC3](../../decisions/entries/YZC3-start-check-required-run-and-lock.md) item 5,
[ADR-5ZRX](../../decisions/entries/5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md) item 5,
[ADR-X7JD](../../decisions/entries/X7JD-menu-actions-locked-during-the-certification-locks.md),
[ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md) item 5.

In this section, a check is an EP pair quick check, the start check or the full benchmark.

1. **A check waits for no work.** The server refuses a check start with 409 `pipelines-running`, with the holders in
   `gpu_held_by`, while one of these runs (the `kind` is in brackets): a realtime pipeline or its startup
   (`realtime`), a recording (`recording`), a connected camera group with no realtime pipeline (`cameras`), a
   post-hoc mocap or calibration pipeline (`posthoc`), a sync job (`sync`), an export of each kind, Blender included
   (`export`), the file copy of a video import (`import`), the Blender add-on install (`blender-addon`), an EP pack
   remove (`ep-pack`), and a camera detection (`detect`).
2. **No work starts during a check.** While a check runs, the server refuses each of those starts with 409
   `quick-check-running` and the facts of the run. While an EP pack remove runs, it refuses them with 409
   `ep-pack-running`. An EP pack install takes no claim and refuses no start: an install does not register the
   package in ONNX Runtime, so it has no conflict with a running session ([ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md)).
3. **Start check required.** While the start check is required, the server refuses each camera start and each
   pipeline start with 409 `start-check-required` and one sentence.
4. **Always allowed.** Reads, the cancel of a check, the shutdown, the close of cameras, the stop of a recording, the
   cancel of a pipeline, a sync job or an export, the open of a `.blend` file in Blender and the save of a
   calibration transform. freemocap has no camera pause
   ([ADR-SF47](../../decisions/entries/SF47-no-camera-pause.md)). The camera detection is allowed, except as item 5
   states.
5. **No Detect during a check that opens cameras.** The server refuses `/skellycam/camera/detect` with
   `quick-check-running` while a start check or a full benchmark runs. `camera_starts_admitted` does it, with the
   claim kind `detect`. A Detect stays allowed during the quick check of one pair and during an EP pack install,
   because they open no camera. While a Detect runs, its claim refuses the start of a check (`pipelines-running`).
   The UI shows the refusal in the error banner, and removes it when the state shows no running check. The UI does
   not send the automatic Detect while the state shows a start check or a full benchmark. It sends it when the state
   shows the end.
6. **No queue.** A refusal is the answer to that request only. The server stores no gate and queues nothing. After
   the check ends, the user starts the work again.
7. **One lock.** `CheckManager.admission_lock` in `skellycam/certify_app/quick_check.py` closes the race of
   two starts in one instant. A check reads the holders and sets its run under the lock. Each other start checks for
   a run and registers a claim (`PipelineHold(kind, "starting")`) under the lock. The lock is never held across a long
   start. `FreemocapApplication.pipeline_holds()` is the one list of what runs.
8. **Names.** `pipelines-running`, `gpu_held_by` and `PipelineHold` are historical names. They cover all work, CPU
   work and cameras included. `kind` is an open string in the message model and in the client schema.

### The locks

- **One gate.** The app has two locks: the lock of the start check and the lock of the full benchmark. One gate
  (`appLocked`) covers the two locks. It covers the `inert` layer, the keyboard shortcuts and the actions of the
  Electron menu. During each lock, the whole app is locked: the server connection panel, the log terminal and the menu
  actions too. Only the certification dialog stays usable
  ([ADR-X7JD](../../decisions/entries/X7JD-menu-actions-locked-during-the-certification-locks.md)).
- **Start check.** While the start check is required, the dialog opens in a required mode with no cross, no Close
  and no Escape. The rest of the app is `inert` and dimmed, the expand button of the collapsed sidebar, the server
  connection panel and the log terminal included. The server refuses each camera and pipeline start (item 3). The
  lock comes from the current `certification.start_required` of the server, never from client history.
- **Full benchmark.** The app is locked during the run, as during the start check. "Cancel check" stays usable, and a
  cancel unlocks the app at once.
- **What the dialog shows during a lock.** The certification dialog must show all that the user needs during a
  check, in a minimal way: an animation while the check runs, and the states "hung", "failed" and "server crashed".
  The animation must freeze when the check hangs
  ([ADR-X7JD](../../decisions/entries/X7JD-menu-actions-locked-during-the-certification-locks.md)).
- **Hung and server stopped.** The dialog finds each state from what the client observes now
  ([ADR-3YWF](../../decisions/entries/3YWF-certification-dialog-shows-hung-and-server-stopped.md)):
  - each change of `certification.run` in the server state is progress. The same run again is not progress;
  - heartbeat: while a check runs (the start check, a quick check or the full benchmark) and its process is alive
    (`CheckJob.is_alive`), the server counts `certification.run.heartbeat` up by 1 every 30 s
    (`HEARTBEAT_SECONDS` in `skellycam/certify_app/quick_check.py`). Each new value changes the run, so it starts
    the 180 s again, also when no progress comes. "Alive" means only that the process runs
    ([ADR-X57J](../../decisions/entries/X57J-certify-heartbeat-every-30-s-and-restart-lines.md));
  - hung: the client is connected, a check runs, and its run did not change for 180 s: no progress and no heartbeat
    (`HUNG_AFTER_MS` in `freemocap-ui/src/hooks/useCheckWatch.ts`). The line is "The check hung: no progress for 3
    minutes. Restart FreeMoCap and try again."
    ([ADR-X57J](../../decisions/entries/X57J-certify-heartbeat-every-30-s-and-restart-lines.md));
  - server stopped: the connection is lost, and the last state before the loss had a running check. The line is "The
    server stopped. Restart FreeMoCap and try again."
    ([ADR-X57J](../../decisions/entries/X57J-certify-heartbeat-every-30-s-and-restart-lines.md));
  - the line is under the sub-title of the dialog. In the two states the running icon stops turning
    (`animation-play-state: paused`). It turns only while neither line shows;
  - progress clears "hung" at once and starts the 180 s again. A new connection clears "server stopped". No line gates
    a request, and no line changes the label of a control or disables it. The start button follows only the current
    run ([User-facing wording and the dialog](#user-facing-wording-and-the-dialog) item 2,
    [ADR-2CC2](../../decisions/entries/2CC2-run-quick-checks-button-rounded-estimates-and-run-a-full-benchmark.md));
  - the header comment of `CertificationDialog` states these states. The owner chose the two lines (Q329). After a
    server restart the rows keep "Not run in this session" (Q331,
    [ADR-X57J](../../decisions/entries/X57J-certify-heartbeat-every-30-s-and-restart-lines.md)).
- **The way out.** When a check fails or hangs, the user can close the app. The close of the app must stop the server
  ([App close and exit notice](#app-close-and-exit-notice) item 1). The user then starts the app again and tries
  again ([ADR-X7JD](../../decisions/entries/X7JD-menu-actions-locked-during-the-certification-locks.md)).

## Camera safety

Origin: [ADR-7RFY](../../decisions/entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) items 7 and
10, [ADR-D5NG](../../decisions/entries/D5NG-camera-safety-around-a-check.md) item 3,
[ADR-3MS7](../../decisions/entries/3MS7-a-wedged-camera-refuses-the-check.md),
[ADR-00N9](../../decisions/entries/00N9-the-wedge-refusal-reads-skellycams-wedged-camera-ids.md),
[ADR-6YY0](../../decisions/entries/6YY0-quick-level-budget-session-checks-and-preview-payload.md) item 8,
[ADR-FS03](../../decisions/entries/FS03-crash-record-and-incomplete-reports.md) item 6,
[ADR-E9BT](../../decisions/entries/E9BT-the-pop-up-of-an-unchecked-camera-model.md).

1. **Cameras.** freemocap does not pick cameras. skellycam checks each detected real camera by its own rules. On
   Windows, level quick opens each of them. An open camera group refuses the check
   ([Busy rule and locks](#busy-rule-and-locks) item 1). freemocap closes no camera by itself.
2. **A hung camera.** The start check and the full benchmark refuse with 409 `camera-not-responding` and `camera_ids`
   while `camera_group_manager.hung_camera_ids` of skellycam is not empty. The refusal is in the two start routes of
   `skellycam/certify_app/quick_check_router.py`, not in `pipeline_holds`. The text is "The <check> cannot start: a
   camera stopped responding (<ids>). Replug it. If the <check> is still refused, start FreeMoCap again." freemocap reads the field in
   one function and never changes it. The field is not a decided field of the host API of skellycam. A test fails
   when skellycam removes or renames it.
   A wedged camera also refuses the check, after this refusal, with 409 `camera-wedged` and `camera_ids`
   ([ADR-3MS7](../../decisions/entries/3MS7-a-wedged-camera-refuses-the-check.md),
   [ADR-00N9](../../decisions/entries/00N9-the-wedge-refusal-reads-skellycams-wedged-camera-ids.md)). A camera is
   wedged when skellycam's `CameraGroupManager.wedged_camera_ids()` lists it: each camera whose failure blocks, with a
   code of `WEDGE_CODES` (`stalled`, `hung`, `device-removed`, `process-ended`) or of `CUT_CODES` (`camera-close-cut`,
   `not-killed`). This includes a failed, dead or unselected camera of an open group and a camera of a closed group.
   `_wedged_cameras` of `freemocap/certify_values.py` reads only that function, and it changes nothing. The text shows
   the code as skellycam gives it. The shared folder gets the value through
   `CertifyApp.wedged_cameras` (`{camera_id: (name, code)}`). The text names each camera by its name, never by its
   `camera_id`: "The <check> cannot start: camera <name> (<code>) stopped sending images. Replug it, turn it on again,
   then start the <check> again." `<check>` is "quick check" or "full benchmark". The dialog shows a server refusal
   alone, with no lead-in, so each refusal names the check that cannot start (owner, 2026-12-15). When a camera has a
   code of skellycam's `CUT_CODES` (`camera-close-cut`, `not-killed`: its process could not be closed), the text names
   only those cameras: "The <check> cannot start: camera <name> (<code>) could not be closed. Restart the computer, then
   start the <check> again." A restart of the computer also frees the other cameras (owner, 2026-12-15). The shared
   router keeps a copy of the two codes (`CLOSE_FAILED_CODES`); a freemocap test checks it against skellycam.
   The name is the name that `wedged_camera_ids()` gives. When it is empty, the name comes from
   `FreemocapApplication.camera_names`, which `to_state_dict()` of the app fills from the configs of the open groups.
   A name equal to the default name `Camera-<camera_id>` holds the id, so it is no name. A camera with no known name
   is "a camera". The guard test fails when skellycam removes or renames `wedged_camera_ids()` or changes its shape.
3. **Stop grace.** A stop or an abandon of a running part waits for `certify()` to return. In the part of skellycam it
   waits for `CAMERA_CANCEL_GRACE_SECONDS` at most (53 s + 14.5 s for each camera, sized for 8 cameras: 169 s;
   [ADR-CK2N](../../decisions/entries/CK2N-longer-wait-for-the-cancel-of-a-camera-check.md)), in
   `skellycam/certify_app/quick_check.py`. The other parts keep the grace of 5 s (`CANCEL_GRACE_SECONDS`). After
   the grace, the kill of the process tree stays as the last resort. The owner has not decided the kill after the
   bound of skellycam.
4. **skellycam's quick part.** With no camera plugged in, its camera rows read "not checked". Nothing fails, and the
   app opens. A camera counts as checked for each model (USB vendor id and product id) on this system. A camera that
   is only plugged in starts no check. The server lifespan starts skellycam's `DeviceNotifier` and stops it first at
   shutdown.
5. **An unchecked camera model** ([ADR-E9BT](../../decisions/entries/E9BT-the-pop-up-of-an-unchecked-camera-model.md),
   skellycam ADR-6M27). freemocap sets `camera_group_manager.ask_unchecked = True` at startup. Each camera open
   passes the gate of skellycam: the apply route and the realtime start. A camera open with an unchecked model gets
   409 `camera-unchecked` with `models` (`device`, `product`, `name`, `camera_ids`). The 409 is the trigger of the
   pop-up. The UI does not ask for the models first. The pop-up is not a lock.
   - "Not now" sends the same request again with `unchecked: "not-now"` and `not_now_models`. `unchecked` takes only
     `"not-now"`. The tools and the e2e helpers send "Not now".
   - "Check now" runs only the camera part (`only_cameras`) with the `cameras` labels of `unchecked_cameras`. It
     writes no start-check record. With an open camera group, the check is refused.
   - After a pass or a fail the UI sends the request again. After a cancel, a crash or a refusal it does not.
   - A camera that hangs in a check with a camera part is held (`hold_hung`): the ids that certify gives in
     `wedged_out`, else `camera_ids_for_labels` of the wedged labels. A run that stops badly also holds the cameras
     of the selected models. `cameras_checked` of `CertifyApp` does this after `job.end()`, while `run` is still set.
   - The certification button shows "camera not checked" while `unchecked_cameras` is not empty, also after
     "Not now".

## App close and exit notice

Origin: [ADR-FS1H](../../decisions/entries/FS1H-exit-notice-and-shutdown.md),
[ADR-D5NG](../../decisions/entries/D5NG-camera-safety-around-a-check.md) item 1.

1. **Electron close.** A close of the app sends `POST /shutdown` to the backend. Electron waits `SHUTDOWN_GRACE_MS`.
   It kills the process tree only as the fallback, and only one time for each close
   (`freemocap-ui/electron/main/services/python-server.ts`). `SHUTDOWN_GRACE_MS` stays 10 s until the owner measures
   a shutdown with cameras attached. The measurement procedure is G9 of the checkpoint.
2. **Close during the camera part.** While the part of skellycam in a start check or a full benchmark runs, the answer
   of `POST /shutdown` has `camera_close_seconds` (`QuickCheckManager.camera_close_seconds`, equal to
   `CAMERA_CANCEL_GRACE_SECONDS`). Electron then waits `SHUTDOWN_GRACE_MS` plus that time before it kills the process
   tree. The kill stays as the last resort after the limit. A native message box tells the person: "FreeMoCap is
   closing the cameras of the camera check." and that FreeMoCap closes by itself when it is done. `[NV]`: the message
   box on macOS and Linux.
3. **Exit notice.** The first act of the backend on a requested exit is `skellytracker.note_exit_requested()`. It is
   called in `POST /shutdown` through `to_thread`, before `close_camera_groups()`. It is called in
   `serve_application` when the reload stop is first seen and no fatal error set the kill flag. It is called in the
   SIGINT and SIGTERM handler of `freemocap/__main__.py`. It is not called on the fatal-error path.
4. **The rule of skellytracker (skellytracker ADR-ER5X item 5).** Only the process that opened a GPU EP session writes
   a session marker. An end of that process with no clean interpreter exit and no notice counts as an unclean exit.
   Two in a row mark the pair failed. Thus a process that held a GPU EP session must give the notice before it ends
   on purpose by `os._exit`, terminate or kill. It must never give the notice on a crash or a hang.
5. **A child ends its own session.** freemocap must ask a child process that holds a GPU EP session to end. The child
   ends its session and gives the notice. A kill comes only after a grace time:
   - the dataset preparation worker: a stop file, exit code 130, the kill after 10 s;
   - a pair child of the full benchmark: `STOP_GRACE_SECONDS` (1.5 s) in `freemocap/certification.py`;
   - the fresh copy of the realtime quick check: the closed stdin, then `REALTIME_STOP_GRACE_SECONDS` (3 s).

   The certify children of skellytracker write no marker, so their kill adds no count.
6. **A stale backend.** A start without `--port` sends `POST /shutdown` to the process that holds port 53117. It waits
   5 s, and then it kills that process (`freemocap/utilities/kill_process_on_port.py`).
7. **Tools.** `tracker_matrix` and `machine_benchmarks` wait for their child, which ends by itself on Ctrl+C.

## Crash record and incomplete reports

Origin: [ADR-FS03](../../decisions/entries/FS03-crash-record-and-incomplete-reports.md).

1. **Crash record.** While a check runs, freemocap writes the name of the running check to a small file:
   `<base data folder>/certify/running-check.json` (the level, the pair and the newest progress message). It rewrites
   the file at each new progress message. It removes the file at each ordinary end of the check
   (`skellycam/certify_app/crash_record.py`).
2. **Found at launch.** A crash record found at launch records the running check as `fail` with `crashed`, and the
   unfinished checks as `not-run` with `interrupted`. The exit code of a crash is the failure fact `exit_code` in
   `facts` (format 1.13.0, 5.8 rule 9). The check is not run again automatically. Its report is in the
   share list, marked incomplete. A crash of the child process ends in the same record.
3. **Pair failure.** At level quick, a crashed check counts as failed for its provider and GPU only. At level full,
   only a crashed `:probe` or `:video` check fails its pair. freemocap writes the pair failure through the public
   `record_failed_pair` of skellytracker. An EP or GPU that the system no longer has is logged, not raised.
4. **Start check.** A crash during the start check, in the part of each package, writes the record of a finished
   start check of [Start check](#start-check) item 4 ([ADR-KW7P](../../decisions/entries/KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md)).
5. **Incomplete report.** A cancelled or crashed run keeps its finished stages in a report that the user can share.
   The report is marked incomplete, and the other checks are "not run". The share list shows "incomplete" on its
   line.
6. **Abandon.** When the backend dies during a run, the running `certify()` of each package gets `abandon`
   (skellycertify format 2.4). It stops as for a cancel, with its clean-up, and no report goes to the hand-in list.
   The child ends when `certify()` returns, or after the stop grace of [Camera safety](#camera-safety) item 3. Between
   two packages it ends at once.

## Report file and privacy

Origin: [ADR-8BP8](../../decisions/entries/8BP8-report-file-and-format-1-10-0.md),
[ADR-7E3C](../../decisions/entries/7E3C-second-privacy-guard-in-the-report-file.md),
[ADR-4ZPY](../../decisions/entries/4ZPY-hand-in-leaves-out-a-refused-report.md) items 1 and 4,
[ADR-5BZG](../../decisions/entries/5BZG-hand-in-offered-file-network-fallback-first-send-and-public-fork.md) item 4,
[ADR-XBM5](../../decisions/entries/XBM5-format-1-12-0-reason-texts-in-the-report-file.md),
[ADR-H29J](../../decisions/entries/H29J-freemocap-writes-certify-report-format-1-13-0-alpha-2.md) and
[ADR-EQ0E](../../decisions/entries/EQ0E-format-1-13-0-platform-item-failure-facts-log-windows-and-templates.md).

1. **Format.** freemocap follows skellyspecs report format 1.13.0-alpha.3 (`certify-reports/report-format.md`; the
   owner chose the latest format, Q7). The text of the spec is the authority. The module of freemocap, the report of
   a crash record and the file declare `skellycertify.report/1.13.0-alpha.3`. A move to a later format needs the owner.
2. **No rewrite.** The writer keeps the schema id of each module report. freemocap never rewrites or changes the
   report of a package. Old pending reports with old ids pass through unchanged.
3. **One file.** The file is `certify-report-<yyyymmddThhmmssZ>.md`. `skellycam/certify_app/report_file.py` builds
   it at hand-in from `read_report()` of the chosen reports, as a pure function of the module reports, the note and
   the `app` block. Several modules of one package and modules of several packages can be in one file. The modules
   are in the order of `created_utc`, then of report id, so the same reports give the same bytes. The file is kept
   under `<base data folder>/certify/` when the user accepts it ("send" or "opened").
4. **Time.** The file name and the header take the earliest `created_utc` of the reports. The skellycertify spec can
   change this rule later ([ADR-4MF1](../../decisions/entries/4MF1-owner-answers-to-the-certification-questions.md) item 6).
5. **Parts.** The Markdown part follows section 4.2 of the spec. A summary table has rows only for a failed section
   (for a failed check when a module has no sections). A file with no failed row has no table. The benchmark table
   has the header `| GPU | Module | Stage | ms/frame set | Frame sets/s |`. The JSON block holds each check. Each item
   of the `checks` list of a module is on one line of the block. The rest of the block is as `json.dumps(indent=1)`
   gives it.
   - Part 3 has the line `- Recording disk:` from the first module whose `host.recording_disk` is an object: the kind
     (`NVMe`, `SSD`, `HDD`, `USB disk`, `network disk` or `unknown`), then `, <write_mib_s> MiB/s` when it is known.
   - From 1.13.0, part 6 also has a row for each `platform`, `codec` and `usb-controller` item, in the order of
     `summary`. A `codec` item with a `device` reads `<name> on <GPU>`. A `usb-controller` item reads
     `USB controller <device>`.
   - The table of the checks that did not pass is `| Package | Module | Reason |` (spec 4.2 part 8). `Reason` is the
     text for the person of the reason code. `reason_text()` in `report_file.py` finds it in this order: the text of a
     common code of spec 5.3 (`COMMON_TEXTS`), else the text of the package that owns the code, else
     `did not pass a check`. The text of freemocap is in `REASON_TEXTS` of `freemocap/certification.py`. freemocap
     also owns `reason-lost` in the report of another package. An exception class name as a code of freemocap reads
     "The check stopped with an error." (`EXCEPTION_TEXT`, owner Q325). From 1.13.0 freemocap writes the common code
     `raised`, which reads "The check stopped with an unexpected error." (`COMMON_TEXTS`). The text of another package is the `text` of its entry in its template file
     `certify-templates.toml`, in its package folder or the folder above it, when the file names the package; an
     entry with a `team_note` is a note for the team. Else it is in the table with the cells `Code` and
     `Text for the person` of `<package folder>/REASON_CODES.md`. A text that starts with `A note for the team` marks a
     note for the team.
   - A note for the team gives no row. Identical rows are one row.
   - A text with more than 200 characters, a character that rule 18 of spec section 6 does not keep, `://` or `www.`
     gives `did not pass a check`. A missing list or a list with no texts gives `did not pass a check`.
   - The writer never uses the camera texts of the UI (`CAMERA_REASON_TEXT`) for skellycam. Until skellycam ships its
     texts, each code of skellycam that is not a common code reads `did not pass a check`, also a note for the team
     (owner, Q326).
6. **Components.** Each check of the module of freemocap has `module` (`certification.COMPONENTS`). Each such check
   that ended `pass`, `fail` or `record-only` gets a `component` item with its result. A Blender that is not
   installed gives the check `not-run` with `not-installed` and the `component` item `skipped` with `not-installed`.
   The file prints it as "skipped (not installed)". The file prints a `skipped` item with the reason `declined` as
   "skipped (declined)". freemocap writes no such item.
7. **Note.** `clean_note()` in `report_file.py` cleans the note. `cleanNote` in
   `skellycam-ui/packages/certify/certification-hand-in.ts` mirrors it. The shared cases are in
   `clean-note-cases.json`. The dialog shows the cleaned text while the user types. The note stops at 2000
   characters. The note is written before the user views the file, because it is part of the file.
8. **Harmless printing.** A value that looks like an IPv4 address and link markup are printed harmlessly in the
   Markdown part only. The JSON block keeps each value.
9. **Privacy rules.** The builder applies privacy rules 1 to 11 of the spec. The `name` of an item directly in the
   `test_media` list of a module is exempt from rule 7 (a media extension). The module of freemocap holds no path.
   The `app` block has no tree-modified flag. freemocap builds `host.gpus` of its module from `probe_host()` of
   skellytracker.
10. **Second guard.** The builder refuses a module report when a key or a string value of it holds one of these:
    - the user name or the host name of this system. The names are the names that the note scrub reads, and also the
      first label of a dotted host name. The match ignores case. A name of 5 characters or more matches also inside a
      longer word. A shorter name matches only as a whole word, as in the note scrub. A generic name
      (`NOT_PRIVATE_NAMES`, for example `localhost`, `user`, `test`, `ubuntu`) never matches.
    - a Windows device instance id with its instance part (`USB\VID_xxxx&PID_xxxx\...`, `PCI\VEN_...\...`).
    - a device location path (`PCIROOT(`, `USBROOT(`, `ACPI(`).
    - a home folder path in any case (`/home/`, `/users/`, `/root/`, for example `/mnt/c/users/<name>`). Privacy
      rule 1 already refuses each drive path, also `c:\users\<name>`.
    - an IPv4 address: four parts alone, not in a longer dotted run, with a first part of 10 or more, and not in the
      value of a key that holds `version`.

    The skellycertify relay and the spec of skellycertify do not enforce these rules. The 11-step camera name filter
    of skellycam (`specs/certify.md` section 9.4) is not built. The guard of freemocap is a second guard. It does not
    replace the filter of skellycam or the privacy rules of the spec. The builder refuses; it never rewrites.
11. **Leave out, do not refuse all.** At hand-in, `build_shareable_report_file` in
    `skellycam/certify_app/report_file.py` tests each module report alone against privacy rules 1 to 11 and the
    second guard. It leaves out each module report that they refuse, and builds the file from the other reports. When
    it leaves out each report, it refuses the build, and the detail holds each reason. A rule of the whole file, the
    note or the `app` block refuses the whole file.
12. **Refusal sentence.** The code of the second guard is `private-data`. A refusal by rules 1 to 11 keeps the code
    `privacy-rule`, with the rule number in `rule`. The detail is one sentence for the person. It names the report
    (the package), the place (for example `summary[2].name`) and the kind. It never quotes the value. Below a key that
    breaks a rule or holds a private value, the place is "a key of <parent>". When the build is refused, the dialog
    shows "Could not build the report: " and the sentence. The issue form uses the same file, so it is not offered.
13. **Public commit.** Until the release, the public repository of freemocap is the fork of `domisjustanumber`. At the
    release, all repositories move to the `freemocap` owner. A freemocap module counts only as a record
    (`commit-not-public`) until its commit is on a pushed branch of that public repository. A push is the decision of
    the owner.
14. **Module fields of 1.7.0 to 1.10.0.** The module of freemocap has `seconds`, the length of the whole run in
    seconds with one decimal. A crash record has no `seconds`. `_host()` of `freemocap/certification.py` rounds
    `memory_bytes`, `vram_bytes` and `shared_memory_bytes` down to a whole MiB. `certify()` and `certify_plan()`
    accept the option `setups`. freemocap has no setup check: each plan has `"setups": []`, and the option changes
    nothing.
15. **Fields of 1.13.0.** `host.os.key` is the OS key of spec 3.10, for example `windows-11-x86_64`. `host.os.distro`
    is the `ID` of `/etc/os-release` on Linux, else `null`. `_os_key()` of `freemocap/certification.py` uses the rule
    of `_os_key()` of skellytracker, so both packages give one key on one system. A part that is not known, or an
    architecture other than `x86_64` and `arm64`, gives the key `null`. Each item of `host.gpus` has `driver_stack`
    from `probe_host()` of skellytracker.
    - A check that fails on a caught exception has `facts` (spec 5.8 rule 9, 5.9): `error`, and `hresult`, `errno` or
      `code` when the error has a number (`error_numbers()` of skellytracker). `numbers` keeps the measurements. A
      check that does not fail has no `facts`. A row of `cleanup` has no `facts`.
    - The crashed check of the report of a crash record has the exit code of the certify child in `facts.exit_code`.
    - `failure_facts` of each entry of `specs/certify-checks.yaml` lists the facts that a failure of the check can
      write.
    - The report file prints `- Recording disk:` when a module has `host.recording_disk`. The component table also
      has a row for each `platform`, `codec` and `usb-controller` item (spec 4.2 parts 3 and 6).
    - freemocap does not write `host.recording_disk`, the `platform` item or `certify-templates.toml` yet.

## Hand-in

Origin: [ADR-5XXN](../../decisions/entries/5XXN-hand-in-relay-and-test-mode.md),
[ADR-5BZG](../../decisions/entries/5BZG-hand-in-offered-file-network-fallback-first-send-and-public-fork.md) items 1
to 3, [ADR-4ZPY](../../decisions/entries/4ZPY-hand-in-leaves-out-a-refused-report.md) items 2 and 3, [ADR-4MF1](../../decisions/entries/4MF1-owner-answers-to-the-certification-questions.md) item 10,
[ADR-7RFY](../../decisions/entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) item 12,
[ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md),
[ADR-00BA](../../decisions/entries/00BA-certify-relay-address-from-a-variable-or-an-ignored-file.md),
[ADR-3H7Y](../../decisions/entries/3H7Y-no-relay-address-turns-certify-reporting-off.md).

1. **Nothing automatic.** A run sends nothing. A file goes out only after the person chose to send it. The app must
   offer the exact file. "Send reports + Continue" sends at once. A different button ("View reports") opens the exact
   file that a send gives ([ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md)). "send" and "opened" carry the report ids, the note and the SHA-256 of that file. The backend builds
   the file again and answers 409 `file-changed` when the SHA-256 differs.
2. **One hand-in.** One hand-in is one file and one issue with each pending report of that backend host that the file
   holds. A passed quick check alone gives no hand-in prompt. A failure report is always offered, also for a pair with
   a reviewed row.
3. **One file in each step.** The view, the send, the outbox entry, the retry and the issue form use the same file.
   `report_file_for` in `skellycam/certify_app/relay.py` gives the left-out reports. The outbox entry holds only
   the ids of the reports in the file. A relay 200 marks only these reports `covered`, and "opened" marks only these
   reports. A left-out report stays `pending`. When the person accepts the file ("send" or "opened"), each report
   left out of it goes in `<base data folder>/certify/left-out.json`. Then `pending_reports` of the `certification`
   state does not hold it: the button suffix and the count do not show it, and a later hand-in does not leave it out
   again. Its file stays in its store, and `GET /certify/hand_in` still lists it.
4. **The person is told.** The answer of `POST /certify/hand_in/file` has `left_out`: `report_id`, `code`
   (`privacy-rule` or `private-data`), `rule` and `detail`. The dialog and the report pop-up show "Left out of this
   report file: " and the detail. The file holds no reason.
5. **Stores.** skellytracker keeps its reports and their states. freemocap keeps its own reports with a `pass` or
   `fail` check in `<base data folder>/certify/reports/<id>.json` and their states in
   `<base data folder>/certify/hand-in.json`, with the shapes and rules of skellytracker: `pending_reports()`,
   `read_report()` and `mark_reports(ids, state, *, reference=None)` with the states `pending`, `opened` and
   `covered`. An older quick pass whose passed checks a newer pass repeats is pruned. Failures, handed-in reports and
   `full` reports stay. The hand-in routes merge the two stores. Each mark goes to the store that holds the id.
6. **skellycam reports.** skellycam keeps no reports. Until it has a store, freemocap keeps each skellycam report with
   a `pass` or a `fail` in its own hand-in list, unchanged, with a new file name (`keep_report` in
   `freemocap/certification.py`).
7. **Retry.** On "send", the exact accepted bytes go to `<base data folder>/certify/outbox/` with a retry count. Only
   that file is sent again, byte for byte, at the next backend start. The backend acts on the `retry` flag of the
   error body, never on the status number. After the first send and 3 failed retries, or `retry: false`, the app
   offers the issue form. 413 and 422 are permanent: the app offers the issue form at once. For 422 `privacy-rule` it
   tells the person the rule number. A 200 with an issue of skellycertify marks the reports `covered` with the issue
   link, and deletes the outbox copy.
8. **Network failure.** After a relay failure `network` (no connection, TLS, proxy or time-out), the app offers "Save
   file and open issue form" at once. The outbox copy and its retry at the next backend start stay, with the limit of
   item 7. The send answer and the outbox entry have `offer_issue_form` true, and the entry keeps `retry_pending`
   true.
9. **Relay off.** Only a clear `enabled: false` from `GET /health` means that the relay is off. A failed or unclear
   health check goes on to the normal send. When the relay is off, the app offers the issue form at once, keeps no
   outbox copy and counts no retry. The dialog makes no health call when it opens.
10. **Address.** The tracked source code of freemocap holds no relay address
    ([ADR-00BA](../../decisions/entries/00BA-certify-relay-address-from-a-variable-or-an-ignored-file.md)). The
    server uses the first address of this list:
    1. the environment variable `FREEMOCAP_CERTIFY_RELAY_URL`, when it is set. An empty value means that the relay is
       off.
    2. the git-ignored file `freemocap/certify_relay_url.txt`. It holds only the address. The server removes the
       whitespace. An empty or missing file gives no address. Only `freemocap/certify_values.py` reads the file, and
       it gives the address to `CertifyApp.relay_url`. A developer writes the file in a dev checkout. The installer
       build writes it from the repository variable `CERTIFY_RELAY_URL` (not a secret: each installer holds the
       address), and `freemocap.spec` puts it in the bundle next to the module. A build with no variable succeeds
       with the relay off, and prints one line that says so.
    3. no address.

    The address has no UI.

    The address is the reporting switch ([ADR-3H7Y](../../decisions/entries/3H7Y-no-relay-address-turns-certify-reporting-off.md)).
    With an address, reporting is on. With no address, reporting is off. Only the configuration counts: the answer of
    `GET /health` (item 9) does not change the switch. `certification.reporting_enabled` gives it to the UI. The UI
    shows reporting only when the value is `true`. With `false`, with no field or with no state, reporting is off in
    the UI ([ADR-V99Y](../../decisions/entries/V99Y-freemocap-takes-the-certify-code-of-skellycam.md)). When
    reporting is off:
    - the UI shows no full benchmark, no hand-in, no issue form and no count of reports on the Certification button,
      and it sends no request to the `hand_in` and `full_benchmark` routes. When the app is not locked, the footer of
      the dialog is only "Continue". The button keeps the progress of a running check, the mark of a camera that is not checked and the name of the host;
    - each `hand_in` route and the two `full_benchmark` routes answer 409 `reporting-off`;
    - the retry at the server start sends nothing;
    - certify is off: the app needs no check and shows no certify surface
      ([Certify off and component downloads](#certify-off-and-component-downloads), [ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md));
    - the stores keep their reports, which are pending when reporting is on again.

    The switch does not change the command line or `certify("full")` in Python. A report has no field for it. SkellyCam
    has the same switch, because the server part is in the shared folder.
11. **Issue form.** "Save file and open issue form" saves the file with a browser download and opens
    `issues/new?template=certify-report.yml`. It counts as handed in (`opened`). The route `not_sent` marks the
    reports pending again and deletes each outbox file that holds them. The dialog has no "Not sent" button. "Do not
    send + Continue" calls `not_sent` with the pending reports: they stay pending, and no kept file of theirs is sent
    again. The dialog does not offer to make a hand-in that was made pending again ({L}).
12. **Shared state.** "Opened" lives on the backend, and all users of that host share it.
13. **No reminder.** The idle notice and "Do not remind me" stay unbuilt until the passive record exists. The suffix of
    the Certification button is the only reminder.
14. **Test mode.** The relay stays in test mode until the owner ends it. The owner accepts issues #5 and #6 of
    2026-11-20 (through the relay from alpha.25) as the first real send. No agent and no test contacts the real relay
    ([Tests](#tests)).

## Build identity, facts and the tree rule

Origin: [ADR-NAN5](../../decisions/entries/NAN5-build-identity-by-the-shared-tree-rule.md),
[ADR-S7CX](../../decisions/entries/S7CX-tree-rule-version-2-and-gitignore.md),
[ADR-BW3J](../../decisions/entries/BW3J-repo-table-version-2-of-the-tree-rule.md),
[ADR-TV0V](../../decisions/entries/TV0V-modified-code-standard-of-format-1-11-0-in-freemocap.md).

1. **ONNX Runtime through skellytracker.** freemocap must not declare `onnx` or `onnxruntime` as a dependency. The dev
   pin `onnx==1.22.0` stays only for the legacy tracker benchmark. `freemocap.spec` collects no ONNX Runtime file.
   PyInstaller loads the `hook-onnxruntime.py` of skellytracker through `pyinstaller40`.
2. **Import order.** No freemocap module imports `onnxruntime` before skellytracker. `import skellytracker` sets
   `ORT_DISABLE_TELEMETRY=1`.
3. **Version.** `freemocap.__version__` is SemVer with no leading `v`. A change of its form changes each reader in the
   same commit.
4. **Hardware facts.** skellytracker is the only home of the hardware facts and the live metrics. The `app_opened`
   ping stays in freemocap and takes `probe_host()` and `probe_environment().python.version`. `load_snapshot()` uses
   `LiveSampler`, and its load average is `load_average_1m`.
5. **psutil.** freemocap imports `psutil` directly, so `pyproject.toml` declares it.
6. **UTF-8 output.** `freemocap/__main__.py` sets stdout and stderr to UTF-8 before each other import. A frozen app
   ignores `PYTHONUTF8`. skellylogs does not change for this.
7. **Build identity.** `source_read()` in `freemocap/system/certify/build_identity.py` gives `package.commit`,
   `package.tree_modified`, `package.tree_rule` and `details.tree_read`, one time for each process. The module report
   and the report file declare format 1.13.0-alpha.3.
   `source_identity()` gives the first two and the `commit` of the `app` block.
   - A CI build (`BUILD_GIT_SHA` is 40 hex digits): `BUILD_GIT_SHA`, `BUILD_TREE_MODIFIED`, `null`, `build-file`. The
     workflow computes `BUILD_TREE_MODIFIED` before it writes `build_info.py`. The value in the repository stays
     `None`.
   - A frozen app, or no `.git` beside the package folder: `null`, `null`, `null`, `build-file`.
   - Else `freemocap/system/certify/source_tree.py` reads the checkout: up to six read-only git calls with one deadline
     of 10 s, a kill of the process tree at the deadline, no `GIT_` variable of the caller and no console window on
     Windows. Call 1 must give an empty prefix, else `not-top`: a root inside another repository never gives the
     commit of that repository. No answer gives `null` values and `no-git`, `git-failed`, `git-timed-out` or
     `not-top`. Call 4 also lists each ignored untracked `.gitignore` of the tree with the pathspec
     `:(top,glob,icase)**/.gitignore` (`IGNORE_FILES`).
   - After call 1, `ls-tree HEAD -- certify-tree-rule.toml` reads the rule file of the commit, and `cat-file blob` reads
     its bytes. `tree_rule` is the sha256 of these bytes, or `null` when they are not a valid rule.
   - `tree_check` (`report_file.tree_check`): `git` for the word `git`, `build-file` for a CI value, else `none`. An
     installed or frozen build has no check at run time yet. It gives `none`, or `build-file` from CI.
   - `package.dependencies` (`report_file.dependencies`) has one item for each sibling whose code the run loads:
     skellycam, skellyforge, skellylogs and skellytracker (`SIBLINGS`), and at level full also the Blender add-on,
     which Blender runs for the export. freemocap-stream is in this repository, so its code roots cover it. An item has
     `name`, `version` (the version of the distribution), `commit`, `tree_modified` and `tree_check`. A sibling that is
     an editable checkout gets `source_read` of the root of its `direct_url.json`. Another install, a frozen app or a
     missing distribution gives `commit` `null`, `tree_modified` `null` and `tree_check` `none`. The reads of the
     siblings run at the same time, one time for each process.
   - The reasons (format 7.1 statement 3): `modified-tree` when `tree_modified` is not `false`; `tree-not-checked`
     when it is `false` and `tree_check` is not `git`, `record` or `manifest`; `dependency-modified` when an item of
     `dependencies` is not `false` with one of these three checks. `build-identity` is then `record-only` with no
     reason, and its `numbers.evidence_reasons` holds the codes: format 5.3 keeps them for `evidence.reasons`.
8. **The tree rule.** `judge` applies the shared tree rule of the kit (`certify-tree-rule.toml`, block
   `certify-tree-rule`). A path of class A makes `tree_modified` true: code, tests, tools, lock files, `.gitignore`,
   the rule file, each unknown untracked file and each ignored file in a code root. Class B does not count: the
   `allowed` patterns. Mode bits never count. A commit with no rule file gives `tree_modified` `null` with the word
   `no-rule` and `tree_check` `none`, also when the tree has a rule file. A commit that holds a rule file and a tree
   with no valid rule file give `true`. `judge` checks an ignored
   path that is named `.gitignore` (case ignored) against `allowed`, not against `ignored_in_code`. Thus an untracked
   `.gitignore` outside the allowed folders makes the tree modified, also outside a code root and also when git
   ignores it.
9. **Kit units.** `certify-tree-rule.toml` (block `certify-tree-rule`) and `certify-tree-rule-cases.toml` are a byte
   copy of the kit text that `kit.toml` pins: `[shared]` version 2 and the cases file version 3.
10. **The `[repo]` table.** `code_roots` are `freemocap/`, `freemocap-ui/`, `packages/`, `shared/` and `tools/`.
    `allowed` holds the two module logs, `benchmarks/**` and `current-work-plans/**`. `ignored_in_code` holds the
    `node_modules` folders, `.test-artifacts` and the UI build output. `experiments/` is not in `code_roots` and not
    in `allowed`, so a change of a tracked file in it makes the tree modified. The `version` of the table is 2, and
    it changes the sha256 of `tree_rule`. This repository has no generated version file in a code root: the version
    is a fixed string that bumpver writes, so `ignored_in_code` names no such file.
11. **Tests.** A test runs each case of `certify-tree-rule-cases.toml` through `judge`. The case
    `rule = "not-in-commit"` runs through `read`, with a git stand-in whose commit has no rule file. No path, file name, count or
    git text goes into the report or the log.

## EP packs

Origin: [ADR-BMA1](../../decisions/entries/BMA1-windows-ml-ep-pack-install-and-remove.md),
[ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md) items 5 and 6.

1. **Which EPs.** The install is for each EP whose `installed` is false and whose state is `not_installed` or
   `field_test`, wheel packs and Windows ML packs. The person starts it from the provider list or from the dialog
   "Download components" ([Certify off and component downloads](#certify-off-and-component-downloads)). The remove
   control shows only for an EP whose `PackStatus.source` is `windows-ml` (today `amdgpu` and `migraphx`), whose state
   is not `unsupported` and not `field_test`. A wheel pack (`cuda`, `trt-rtx`) gets no remove control [ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md).
2. **Controls.** In the panel beside the EP setting, Install shows only for `not_installed`. Remove always shows for a
   shown EP. Remove asks first, with "Remove" and "Keep". The app has no Repair button: the user removes, then
   installs.
3. **Busy rule.** An install takes no claim. Only a running install or remove refuses it (409 `ep-pack-running`). A
   remove is refused while a pipeline or a check runs, because a running session holds the package
   (`package-in-use`). While a remove runs, it refuses each other start ([Busy rule and locks](#busy-rule-and-locks),
   [ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md)). A server shutdown cancels a running install.
4. **Job.** One install or remove runs at a time, in a thread of the backend (`freemocap/system/certify/ep_packs.py`).
   The routes are `POST /freemocap/certify/ep_pack/install`, `POST /freemocap/certify/ep_pack/remove` and
   `DELETE /freemocap/certify/ep_pack`. The progress and the last result ride `app_state.state.certification`
   (`pack_run`, `last_pack_result`). The install request has `field_test`: with it, the server calls
   `opt_in_field_test` after its plan check. The install answers 400 `no-pack` when the EP has no pack to download,
   and 409 `cannot-install` when it is installed or skellytracker refuses it ([ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md)).
5. **Place.** The panel stays beside the EP setting (`freemocap-ui/src/components/mocap-setup/ep-pack-panel.tsx`). It
   moves into the Certification dialog when the dialog gets its EP list.
6. **Texts.** The texts of `freemocap-ui/src/services/server/ep-packs.ts` are confirmed as written. A refusal names the
   EP by its label and the action as "provider pack install" or "provider pack remove".

## Certify off and component downloads

Origin: [ADR-NDV8](../../decisions/entries/NDV8-component-downloads-and-certify-off.md).

1. **Certify off.** Certify is off when `skellycam.certify_app.relay.reporting_enabled()` is false. The UI reads
   `reportingOn(certification)`. With certify off, the product works with no check and no certify prompt:
   - The server calls `set_check_rule(reporting_enabled())` of skellytracker one time before
     `FreemocapApplication.create` makes its `InferenceService` (`apply_check_rule()` in
     `freemocap/core/tracking/execution_providers.py`), and each tool that makes an `InferenceService` calls it too.
     The server sets `ask_unchecked = reporting_enabled()`. `POST /freemocap/certify/quick_check` answers 409
     `reporting-off`. The command line and `certify()` in Python stay.
   - The UI shows no Certification button, no certify dialog, no "app locked", no pop-up for an unchecked camera, no
     quick check panel, no "not checked" label or check text in the provider list and its information, and no
     "File report". Nothing of certify shows before the first server state.
   - With certify on, the checks stay as strict as before.
2. **"Download components".** One content lists each absent model file of the pipeline and one row for the
   provider of the `add-pack` offer of skellytracker (`recommend()`), ticked at first, with its label, size, licence
   link and its JPEG decoder in the same row ("includes the GPU JPEG decoder"). There is no row when there is no
   offer, and never a row for an experimental provider. One "Download" starts each ticked item. The model files and
   the provider fail independently. After "Download" the rows stay in place and the tick boxes lock. The last column
   ("Status") shows each ticked row's status, as the certify tables do: "Waiting", the turning `loader-icon` with the
   percentage, "Done", "Failed" or "Cancelled", from `model_download` (a row before `current_file` is done) and
   `certification.pack_run` and `last_pack_result` only. Each failure text shows under the table. "Cancel download"
   and "Cancel install" are in the button line. When each ticked item is done, the one footer button is the teal
   "Continue", which closes the dialog ([ADR-Z1KK](../../decisions/entries/Z1KK-download-rows-stay-and-show-their-status.md)).
   - Certify off: a `Modal` of size `lg`, title "Download components", with no certify text. It opens by itself at
     the start only when a model file of the default pipeline is absent, one time in each app session. A missing
     provider alone never opens it. The welcome pop-up waits until it closes.
   - Certify on: the same content is in the slot `beforeStartCheck` ([Start check](#start-check) item 7).
3. **Layout.** The tick boxes align with the left edge of the "File" header. A heading is never indented more than
   the text under it. The file name and its "for ..." label have one gap and one baseline. The fp16 text is "for
   some GPU providers". No row wraps at the normal window size. The button order is in the UI rules of
   `freemocap-ui/AGENTS.md`.
4. **During an install.** The person can close the dialog and use the cameras, the recording and the processing.
   The progress shows at the provider row of the dialog and the pipeline row of the settings ([EP packs](#ep-packs)
   item 3).
5. **Provider list** (real-time and post-hoc). The list is a `NameDropdownSelector` with `ariaLabel`. It holds
   "Auto" and each provider whose state is not `unsupported`, experimental providers too, installed or not. A
   provider that is not installed has the `download-icon` with the accessible label "Not installed".
   - A choice of a provider that is not installed opens the same dialog for it, with the absent model files that it
     needs. When the install is done, the setting changes to it, also when the person closed the dialogs: the store
     keeps the pending choice for this app session (`freemocap-ui/src/store/provider-choice.ts`). After a cancel, a
     failure, a lost server or another choice in that setting, the old choice stays. A running pipeline does not
     restart: the choice applies at its next start. The dialog shows only the install result of its own provider. It
     does not close by itself when the install is done: "Continue" closes it
     ([ADR-Z1KK](../../decisions/entries/Z1KK-download-rows-stay-and-show-their-status.md)).
   - An experimental provider (`catalog_status` `field-test`) shows "This provider is experimental. It may not work
     reliably on this system. If you have problems, choose Auto or CPU." For one with no download, the dialog has
     only that text, "Cancel" and "Use it", the first time on this system: "Use it" calls
     `POST /freemocap/onnx/execution_providers/opt_in` (`opt_in_field_test`; 400 `unknown-ep` or `not-field-test`).
     For one with a download, the install sends `field_test` ([EP packs](#ep-packs) item 4). With certify on, the
     quick check is still necessary after the opt-in.
   - Certify off and a provider that failed here (`quick-check-failed` or `unclean-exits`): Auto skips it, and it
     stays in the list. A choice of it shows that it failed on this system before, with "Cancel" and "Use it".
     "Use it" calls `POST /freemocap/onnx/execution_providers/clear_failure` (`clear_local_failure`).
   - There is no remove control for a wheel pack. The Windows ML panel stays.
6. **CPU fallback.** When the saved choice is Auto and its GPU provider cannot start (`EpUnavailableError`,
   `SessionCreationError` or `VRAMExhaustionError`), the run starts on the CPU provider. The run record has
   `cpu_fallback` (`execution_provider`, `label`), and `app_state.cpu_fallbacks` (`pipeline_id`, `mode`,
   `execution_provider`, `label`) gives each such run. The UI shows a notice that names the provider and says that
   the run uses the CPU, from the current state only. When the fp32 model files are absent, the run stops with a
   text that says so. A named provider still stops with its error. A CPU failure and other errors are not hidden and
   not retried.

## User-facing wording and the dialog

Origin: [ADR-NG3E](../../decisions/entries/NG3E-user-facing-wording-of-certification.md), freemocap-ui
[ADR-JDH9](../../freemocap-ui/decisions/entries/JDH9-certification-dialog-layout-and-owner-texts.md),
[ADR-FG8V](../../decisions/entries/FG8V-busy-rule-and-admission-lock.md) item 6,
[ADR-YZC3](../../decisions/entries/YZC3-start-check-required-run-and-lock.md) item 7,
[ADR-7RFY](../../decisions/entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) item 13,
[ADR-3BJ7](../../decisions/entries/3BJ7-a-failed-camera-is-a-yellow-warning-when-another-camera-passed.md) (item 15),
[ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md) (the owner's mockup of 2026-12-10, items 7 and 10 to 13).

1. **"System".** The word for the computer is "system" in each text that a user can read: the UI labels, the messages
   that the server sends to the UI and the report file. "Device" is only for a GPU or a camera. A user text never says
   "PC" or "machine". The rule does not apply to code identifiers, log lines, plan documents and test names.
2. **Stable controls.** A label never changes with the history of the client. A refusal or a failure shows as the
   sentence of the server beside the control. The control keeps its label and stays clickable. The Certification
   button never disables and never changes its label. The start button reads "Running..." and is disabled and grey
   (the `secondary` button style) only while the current server state has a run of the level quick
   (`certification.run.level` is `quick`), or while the start request of this window waits for its answer. A click
   during that wait does nothing. When the run ends, it reads "Run quick checks" again and is enabled. It is teal
   (`primary accent`) while the server sends no start result of this server session, or a result of a cancelled
   check. Else it is grey (`secondary`) and stays clickable: a quick check ran. Teal is only for a button that the user
   can click and that is the next step. A refusal with the code `quick-check-running` does not show, because the run
   shows, except while the current server state has a full benchmark
   ([ADR-2CC2](../../decisions/entries/2CC2-run-quick-checks-button-rounded-estimates-and-run-a-full-benchmark.md)).
   The send button is grey and disabled while it reads "Sending..." or "Sent!" ([ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md)).
   A refusal or a failed start check changes neither button.
3. **Reason sentences.** The UI shows a plain sentence for each reason code that it knows (`REASON_TEXT` in
   `freemocap-ui/src/services/server/execution-providers.ts`), not the raw code. A common code of the report format
   (5.3) has the sentence of the report format, word for word (`COMMON_REASON_TEXT` in the same file; a test compares it
   with `COMMON_TEXTS` of `skellycam/certify_app/report_file.py`). freemocap has its own wording only for the other
   codes. A note for the team (`not-built`) is not shown as a reason: the text then ends before its colon, for example
   "Not run" ([ADR-R8ZH](../../decisions/entries/R8ZH-the-dialog-shows-the-report-texts-of-the-common-reason-codes.md)). The camera reason texts of item 15 do not change. The JSON
   block of a report file keeps the codes and the check names. Its Markdown shows the texts of the owners of the codes
   ([Report file and privacy](#report-file-and-privacy) item 5). A failed skellycam row shows the raw check name, except for a camera warning (item 15).
4. **Confirmed sentences.** These sentences are confirmed by the owner. Change them only with the owner:
   - the five pair states and the six quick-check result texts of [Unchecked EP pairs](#unchecked-ep-pairs);
   - the texts of the EP pack panel in `freemocap-ui/src/services/server/ep-packs.ts` and the refusal sentences of the
     provider pack ([EP packs](#ep-packs));
   - the sentences of the common codes: they are the sentences of the report format (item 3);
   - the row words "Partly done", "Failed" for a crashed check and "Skipped" for a Blender that is not installed;
   - the texts of the Certification dialog that the owner wrote (item 7);
   - the words "Pass", "Warning" and "Fail" and the camera reason texts (item 15);
   - the reason sentences of item 3 (`REASON_TEXT` of `skellycam-ui/packages/certify/texts.ts`) and of the EP pack
     codes (`EP_PACK_REASON_TEXT` of `freemocap-ui/src/services/server/execution-providers.ts`) ([ADR-4MF1](../../decisions/entries/4MF1-owner-answers-to-the-certification-questions.md) item 1).
5. **Button.** The "Certification" button is in the main navigation strip, right after the Streaming and Playback
   tabs (`CertificationDialog.tsx` of `@skellycam/certify`, `src/layout/BasePanelLayout.tsx` of `freemocap-ui`).
   It is always visible and never disabled, and its label is fixed. A suffix comes from the current server state:
   `· quick check 1 of 3` while a check runs, else `· N failure(s) to file` when a pending report has a failure, else
   `· N to file`. The button is dimmed while disconnected.
6. **One dialog.** The dialog is the one place of certification. The start check is the same dialog in a required
   mode. "File report" of a failure in the quick-check panel opens it. A failed row of the check table in the dialog
   has no button: the status text has the space (ADR-2CC2).
7. **Texts of the owner.** These texts are the words of the owner. Change them only with the owner:
   - title: "Certify FreeMoCap on this system"; the dialog shows no host name;
   - sub-title while the start check is required: "Before FreeMoCap can start, we just need to verify a few things work
     on your system, as we have not seen some parts of it before." ([ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md)). The sub-title when the dialog opens from the
     Certification button does not change;
   - the heading of the check table: "Quick system checks to run:"; its start button: "Run quick checks", and
     "Running..." while a quick check runs (item 2,
     [ADR-2CC2](../../decisions/entries/2CC2-run-quick-checks-button-rounded-estimates-and-run-a-full-benchmark.md));
     its cancel button: "Cancel checks" ([ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md)). The cancel button of the full benchmark stays "Cancel check";
   - the header of the middle column of the check table: "Estimated time" (ADR-2CC2);
   - the estimate of each row of the check table: "N checks, about T" ("1 check" for one check). T is the
     `seconds_estimate` of the plan of the package, rounded to the nearest 30 s, and at least 30 s: "30 seconds",
     "1 minute", "1 minute 30 seconds", "2 minutes". A package with no checks shows "nothing to check" with no time.
     The downloads and the system changes of the plan follow the estimate. The consent step of the full benchmark
     keeps its own estimate form, for example "about 6 minutes";
   - the full benchmark button: "Run a full benchmark", teal like the other action buttons
     ([Full benchmark](#full-benchmark) item 1);
   - the share heading: "Help FreeMoCap by sharing your (anonymous) results", white and bold; the count line: "Share N
     reports with FreeMoCap"; the note label: "Anything you'd like to tell us about your system or cameras?" ([ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md)).
     Under the note box, the privacy line comes first, then the line "Letters, numbers and basic punctuation are
     kept; ...";
   - the sharing part has no invitation paragraph under the share heading ([ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md));
   - the button "View reports" under the list of pending reports, and the footer buttons: "Do not send + Continue",
     "Send reports + Continue" and "Continue" (item 10);
   - the full benchmark paragraph: "If you have the time (approx 5 to 10 mins), we'd really appreciate the results
     from a full benchmark run on your system." The time figure is replaced by the measured total.
8. **Scope texts of the start check.** The dialog tells what the check covers: "The cameras, freemocap's own checks
   and every GPU execution provider that has no reviewed result on this system." A fixed line under the table says:
   "The camera check opens each connected camera, records a 3-second test clip and then deletes it. Close other camera
   apps (for example LogiTune, Razer Synapse, Teams, browser tabs) first."
9. **Layout.** Buttons must look like buttons, not only text. The dialog must not jump while the checks run. It has a
   clear table of the checks with their status and a moving icon that shows that the work goes on. The gap between
   the table and the start button and the gap between the start button and the share heading are small. The reports do
   not show in the dialog until the checks are complete. [The locks](#the-locks) states what the dialog must show
   during a lock.
10. **Footer.** The owner edited the mockup of the dialog (2026-12-10) ([ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md)). The footer is the same in each mode:
    - While the app is locked, the dialog has no footer: the start check is required (also after a cancel), or a full
      benchmark runs. The server does not release the app then.
    - When the reports show (`reportsReady`) and the server lists a pending report, the footer has two buttons, in this
      order: "Do not send + Continue" (grey, `secondary`) and "Send reports + Continue" (teal, `primary accent`). The
      sharing part has a grey (`secondary`) "View reports" directly under the list of pending reports, before the note
      label. It has no send or "Not sent" button.
    - Else the footer has only "Continue" (teal).
    - "Continue" closes the dialog. After a start check this opens FreeMoCap. "Do not send + Continue" calls
      `not_sent` with the pending reports ([Hand-in](#hand-in) item 11), then continues. "View reports" opens the
      report pop-up for all pending reports (item 11).
    - "Send reports + Continue" sends all pending reports with the note. It closes the dialog only after the send is
      accepted (item 13). When the send fails or the relay cannot take the file, the dialog stays open with the error
      and "Save file and open issue form" in the sharing part. While the issue form is the main choice
      (`issueFormProminent`), the send button is grey.
11. **View reports.** "View reports" opens the report in a second pop-up, not in the first dialog. The pop-up reads the
    file as Markdown: the summary for a person at the top, the JSON below it. The Markdown reader is in-house
    (`report-markdown.ts` of `@skellycam/certify`) and interprets no HTML.
12. **Report footer.** The footer of the report pop-up has the close action at the left and the send action at the
    right, in blue. The send action is "Send report and open FreeMoCap" ("Send reports ..." for two or more reports)
    while the relay can take the file, else "Save file and open issue form". The pop-up shows the share heading, so that it is clear what the send does.
13. **Sending.** While the send runs, the send button reads "Sending...", grey and disabled, with the turning icon.
    The icon has a transparent background. After a successful send the button briefly shows "Sent!", the pop-ups close, the app
    opens and a web browser opens the issue that the send made.
14. **Hand-in lines.** A hand-in line shows the issue link and the report count, but no date. "Open again" of an
    issue-form hand-in opens the form, not the saved file. A hand-in line and a line of a kept file have no button
    ([ADR-D2XS](../../decisions/entries/D2XS-certification-dialog-footer-view-reports-under-the-list-and-the-owner-texts.md)).
15. **Pass, Warning and Fail.** The owner wrote this rule (2026-12-10): "no failure = pass (green) / with a failure =
    fail (red) / new state: warning (yellow). Camera models failing tests should be flagged to the user as a warning
    rather than a fail most of the time." The UI applies it so
    ([ADR-3BJ7](../../decisions/entries/3BJ7-a-failed-camera-is-a-yellow-warning-when-another-camera-passed.md)):
    - The Status column of the check table and of the full benchmark table reads "Pass" in green (`text-success`),
      "Warning: <reason>" in yellow (`--color-warning-text`) and "Fail" or "Fail: <reason>" in red
      (`settings-note-error`), for each package (`STATUS_TEXT` and `statusColour` in
      `skellycam-ui/packages/certify/start-check.ts`). The other states keep their texts.
    - A camera of skellycam is not usable when its summary item is `fail` or `partial` and it has a reason that is not a
      note for the FreeMoCap team, or when its item is `skipped` because it is busy (reason `camera-in-use`). Its reason
      is the code of its first failed check, else of its first `not-run` check with a reason. A camera with a `pass`
      item, a camera skipped because it is reviewed, and a camera whose only reasons are notes for the team count as
      passed.
    - The notes for the FreeMoCap team are `not-built`, `same-model`, `no-native-jpeg`, `no-sequence`, `no-quick-sync`,
      `no-auto-focus`, `auto-off-as-found` and `focus-before-unknown` (`INFO_CODES` in
      `skellycam/certify_app/start_check.py`, `CAMERA_INFO_CODES` in
      `skellycam-ui/packages/certify/report-markdown.ts`). The UI never shows them. The JSON block of the report
      file keeps them.
    - skellycam shows "Warning" with each camera that is not usable when another camera passed, or when no camera that is
      not usable has a failed check. It shows "Fail" with each camera that is not usable when no camera passed and one of
      them has a failed check. It shows "Pass" when every camera is usable and only checks with notes for the team
      failed. When a check of no unusable camera failed, or the system has no camera, skellycam shows its result as
      before, with the raw check name.
    - The server sends this in the skellycam row of `start_results` and `full_results`: `camera_outcome` (`pass`,
      `warning` or `fail`) and `cameras` (`{name, reason}` of each camera that is not usable;
      `camera_presentation` in `skellycam/certify_app/start_check.py`). The `result` of the row and the report file
      keep the `fail` of skellycam. The rule changes no lock, no marker and no button: the result of skellycam never kept
      the app locked ([Start check](#start-check) item 4).
    - The status names each camera and the text of its reason code, for example "Warning: Logitech C922 — does not send
      MJPG video at 30 fps or more". Two or more cameras are separated by "; ". A code with no text, an exception class
      or no code reads "did not pass a check". The result line of the full benchmark reads "skellycam: " and the same
      status.
    - The warning shows only in the Certification dialog. The camera stays usable in FreeMoCap. The camera list shows no
      flag.
    - The rule is only for cameras. Other items, for example an EP that is `partial`, keep their texts.
    - "View report" shows the exact text of the file. It adds only colour to the cells of each `Result` column: `pass`
      green, `fail` red, the `fail`, `partial` or `skipped (busy)` of a camera that the dialog shows as a warning yellow,
      and no colour for a check whose reason is a note for the team. The pop-up finds these cameras from the JSON block
      of the file by the same rule (`warnedCameras` in `skellycam-ui/packages/certify/report-markdown.ts`). The
      table of the checks that did not pass of format 1.12.0 has no `Result` column, so it has no colour. The table of
      format 1.11.0 or earlier keeps its colours ([ADR-XBM5](../../decisions/entries/XBM5-format-1-12-0-reason-texts-in-the-report-file.md)).
    - These rules are not built: "a camera fail is a fail when the system was never seen before"; `no-mjpg-mode` only
      when the camera also has no raw mode at 1280 × 720 and 30 fps or more (the report of skellycam holds no raw
      modes); `focus-not-settable` as a note when the camera has no auto focus (the report cannot tell).
    - The camera reason texts (`CAMERA_REASON_TEXT`; one text for each reason code of skellycam that a person sees):

    | Code | Text |
    |---|---|
    | `timed-out` | its check took longer than the time limit |
    | `crashed` | its camera process stopped unexpectedly |
    | `bad-output` | its check gave a result that could not be read |
    | `hung-at-exit` | its check did not close at the end |
    | `cancelled` | the check was cancelled |
    | `no-version` | the SkellyCam version is not known |
    | `no-commit` | the SkellyCam build is not known |
    | `modified-tree` | SkellyCam has local changes |
    | `tree-not-checked` | SkellyCam was not checked for local changes |
    | `cameras-busy` | another camera window or camera check was open |
    | `over-budget` | the quick check ran out of time before this camera |
    | `backend-missing` | the camera system of this computer is missing |
    | `no-camera` | no camera was found |
    | `ring-lapped` | frames were lost before they could be compared |
    | `no-mjpg-mode` | does not send MJPG video at 30 fps or more |
    | `camera-in-use` | another program is using the camera |
    | `hung` | stopped responding |
    | `rate-low` | sends fewer frames per second than it should; try more light |
    | `rate-high` | sends more frames per second than it should |
    | `too-dark` | the image was too dark to check |
    | `too-bright` | the image was too bright to check |
    | `no-frame` | no frames from the camera |
    | `readback-differs` | does not keep a setting that was set |
    | `setting-reverted` | changed a setting back by itself |
    | `no-image-effect` | a setting did not change the image |
    | `jpeg-damaged` | sends damaged JPEG frames |
    | `jpeg-size-differs` | sends frames of the wrong size |
    | `mode-not-granted` | did not give the video format that was asked for |
    | `take-not-finished` | the test recording did not finish |
    | `take-error` | the test recording had an error |
    | `rows-differ` | the timing data of the test recording does not match its frames |
    | `missing-rows` | frames are missing from the test recording |
    | `gaps-unexplained` | the test recording has gaps that cannot be explained |
    | `group-rate-off` | the frame rate of the test recording is wrong |
    | `too-few-frames` | the test recording has too few frames |
    | `frame-not-decodable` | the test recording has frames that cannot be read |
    | `fat-disk` | the recording folder is on a FAT disk that cannot store files over 2 GB |
    | `disk-stall` | writing the test recording stalled |
    | `write-error` | writing the test recording failed |
    | `clock-base-differs` | its frame times use a different clock |
    | `clock-unknown` | the clock of its frame times is not known |
    | `sample-after-arrival` | its frame times are later than the arrival times |
    | `sample-too-early` | its frame times are too far from the arrival times |
    | `sequence-unreliable` | its frame numbers do not show the dropped frames |
    | `has-sequence` | sends frame numbers |
    | `frame-gaps` | dropped frames during the test recording |
    | `gate-check-failed` | a required check failed |
    | `gate-check-not-run` | a required check did not run |
    | `no-manual-exposure` | has no manual exposure |
    | `prior-failure` | failed earlier in the check, so it was not opened again |
    | `prior-check-failed` | an earlier check of this camera did not pass |
    | `camera-wedged` | stopped responding; unplug it and plug it in again |
    | `camera-not-restored` | a setting was not put back after the check |
    | `not-deleted` | the test files could not be deleted |
    | `no-jpeg` | Intel Quick Sync gave no JPEG |
    | `frames-late` | Intel Quick Sync encoding was too slow |
    | `not-found` | was not found when it was opened |
    | `no-access` | FreeMoCap has no access to the camera |
    | `no-permission` | FreeMoCap has no camera permission |
    | `usb-bandwidth` | the USB port does not have enough bandwidth; try another USB port |
    | `no-mode` | does not have the video mode that was asked for |
    | `below-floor` | has no mode of 30 fps or more at 640 × 360 or larger |
    | `open-failed` | could not be opened |
    | `first-frame-timeout` | sent no image within 5 seconds |
    | `not-ready` | was not ready within 15 seconds |
    | `control-failed` | a camera setting could not be changed |
    | `device-removed` | was unplugged during the check |
    | `stalled` | stopped sending images |
    | `previous-process-alive` | an earlier camera process still holds the camera |
    | `start-method-fork` | the camera process could not start |
    | `stream-error` | the video stream gave an error |
    | `format-changed` | the video format changed during the check |
    | `auto-not-off` | auto focus could not be turned off |
    | `control-absent` | does not have this control |
    | `focus-not-settable` | focus cannot be set |
    | `no-focus-value` | gave no focus value |
    | `too-little-detail` | the image has too little detail to check focus |
    | `focus-step-stopped` | the focus check stopped at an earlier camera |

## Test media

Origin: [ADR-WP3Z](../../decisions/entries/WP3Z-shared-test-media-folder.md),
[ADR-8BP8](../../decisions/entries/8BP8-report-file-and-format-1-10-0.md) item 7,
[ADR-6YY0](../../decisions/entries/6YY0-quick-level-budget-session-checks-and-preview-payload.md) item 7,
[ADR-H059](../../decisions/entries/H059-full-benchmark-stages-order-measures-and-row-count.md) item 3.

1. **One folder for each user.** The test media of the certify runs is in one folder for each user, outside the data
   of each package. Other packages use it too. The rule is in the skellycertify spec (section 2.8).
2. **Location.** `get_test_media_dir()` in `freemocap/system/default_paths.py` gives
   `%LOCALAPPDATA%\freemocap\test-media`, else `~/.cache/freemocap/test-media`. The environment variable
   `FREEMOCAP_TEST_MEDIA_DIR` overrides it.
3. **The app passes it.** The app passes the location to each package. The start check passes it to skellytracker
   always. skellytracker falls back to its bundled file when the folder does not hold it. The full benchmark passes
   it to each package. The pair quick check passes no folder.
4. **No copy.** freemocap copies nothing into the folder. A file that the run reads from its package is reported as
   `bundled`, a file from the folder as `shared`.
5. **Archives.** An archive is one file, `<sha256>.zip`, in the folder.
6. **Test images.** The test images are bundled in skellytracker. They can also be in the shared folder.
7. **Sample recording.** The full benchmark uses `freemocap_sample_data.zip` from `SAMPLE_DATA` of
   `freemocap/tools/datasets/catalog.py`. The archive is kept in the shared folder as `<sha256>.zip`.
8. **Clean-up.** The clean-up of a full benchmark keeps each file that was in the folder before the run
   ([Full benchmark](#full-benchmark) item 6).
9. **Record in the report.** The module of freemocap lists each test file that its checks used, with the SHA-256 of
   the bytes and the size. `quick_frames.zip` (`bundled`, or `shared` when the shared folder holds it) is listed when
   a session check ran on the frames. `freemocap_sample_data.zip` (`shared`) is listed when `recording` checked the
   SHA-256 of the archive. The report of an interrupted run lists no frames for a cancelled session check, because its
   progress does not tell if the session had started ([ADR-4MF1](../../decisions/entries/4MF1-owner-answers-to-the-certification-questions.md) item 4).

## Shared certify folders

Origin: [ADR-3EPR](../../decisions/entries/3EPR-shared-certify-folders-that-skellycam-copies.md), superseded by
[ADR-V99Y](../../decisions/entries/V99Y-freemocap-takes-the-certify-code-of-skellycam.md).

1. SkellyCam owns the certify code that the two apps share: the Python folder `skellycam.certify_app` (the server code)
   and the npm source package `@skellycam/certify` (the UI). freemocap has no copy. A change of the shared code goes to
   `../skellycam` first.
2. freemocap-ui links `@skellycam/certify` with a `file:` entry in `devDependencies`, as the other packages of
   [ADR-9KFC](../../decisions/entries/9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md). The app
   imports it only by its name. It uses only the names that `index.ts` of the package exports. When freemocap needs
   another name, SkellyCam adds it to the export list first.
3. All else comes from the values of the app. `freemocap/__init__.py` sets `SKELLYCAM_CERTIFY_VALUES` to
   `freemocap.certify_values`, so `current()` of `skellycam/certify_app/app.py` reads `certify_app()` of
   `freemocap/certify_values.py`, also in a spawn child. `freemocap.spec` holds `freemocap.certify_values` as a hidden
   import. `freemocap/tests/test_certify_app_second_app.py` checks the values in the process and in a spawn child.
   The UI reads `CertifyAppValues` from `CertifyAppProvider`
   (`freemocap-ui/src/components/certification/certify-app-values.tsx`). That file also checks the hand-written wire
   types of the package against the generated client types, so `tsc` fails when they differ.
4. The lock of the start check is an option of the app with an extra condition of the app (`lock_on_new_platform`,
   `lock_condition`). The default is on. The gate of the full benchmark does not use them.
5. The folder runs the jobs that the app gives (`CertifyApp.jobs`). The cancel stays `DELETE /certify/quick_check`.
6. The shared state dataclasses of `skellycam/certify_app/state.py` and their encoding `to_plain` have the field
   names and types of freemocap's `CertificationSnapshot`. The wire shape of freemocap does not change.
7. The UI texts are one object, `certifyTexts(appName)`, in English only.
8. SkellyCam holds the tests of the shared code (`skellycam/tests/certify/`, `skellycam-ui/packages/certify/tests/`).
   freemocap keeps the tests of its values, its routes, its app, its EP checks and its benchmarks, and the browser
   tests of the dialog in the app (`freemocap-ui/e2e/certification-*.spec.ts`).
9. freemocap's own parts stay outside the shared code: the EP and GPU parts of the check manager and the jobs of its
   packages (`freemocap/system/certify/checks.py`), the build identity (`freemocap/system/certify/build_identity.py`),
   the quick check of one EP on one GPU (`freemocap/api/http/certify/ep_check_router.py`) and its own checks
   (`freemocap/certification.py`).

## Tests

Origin: [ADR-5XXN](../../decisions/entries/5XXN-hand-in-relay-and-test-mode.md) item 10,
[ADR-7RFY](../../decisions/entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) item 14,
[ADR-ENY6](../../decisions/entries/ENY6-test-isolation-for-certification.md).

1. **Relay.** `freemocap/tests/conftest.py` sets `FREEMOCAP_CERTIFY_RELAY_URL` to empty for each test. Tests use a
   fake relay on `127.0.0.1` only.
2. **skellycam.** No test calls the real `skellycam.certify` or `skellycam.certify_plan`. An autouse fixture of
   `freemocap/tests/conftest.py` gives each test a stand-in that refuses, also in the child of a certify job.
3. **Scratch stores.** `freemocap/tests/conftest.py` points the EP store, the EP cache, the base data folder and
   `FREEMOCAP_TEST_MEDIA_DIR` at temporary folders for the whole run (`_isolate_user_folders`). A test must not write
   the real stores or the real test media folder.
4. **No download.** In the fast suite the real `catalog.download` raises, unless the test replaces it or
   `requests.get` (`no_real_download`). A test that reaches the full level of freemocap gives the child a stand-in
   for `certify`. No test runs the real full level of skellytracker.
5. **No EP pack change.** No test installs or removes an EP pack. In the fast suite the lowest real calls of
   skellytracker that change the system raise, unless the test replaces them or a call above them
   (`no_real_ep_pack_change`): `windows_ml._ensure_ready`, `windows_ml._remove_appx`, `installer._install_pack` and
   `installer._trash`. The tests replace `install()` and `remove()` of skellytracker with stand-ins.
6. **No real camera.** The realtime quick check uses the stand-in camera group. No test opens a real camera
   (`no_real_camera_certify`, item 2).
