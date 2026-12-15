"""freemocap's own certify checks (skellycertify report format 1.13.0-alpha.2; ep-certification-integration.md, "freemocap's own
checks"): only what freemocap owns. No check uses a camera. Only `posthoc-session` and `realtime-session` load models,
on the EP that the app selects by default, and they run on skellytracker's test frames (`certify_frames`), downloading
none.

    import freemocap
    plan = freemocap.certify_plan("quick")          # show the plan, then get the consent of the person
    report = freemocap.certify("quick", progress=show, cancel=event)

`certify(level, progress, cancel, *, ui_remote=None, blender_exe_path=None, abandon=None, setups=None)` returns
freemocap's module report; `certify_plan(level)` takes the same options but `abandon` and gives its plan. freemocap has
no setup check (format 1.8.0, 2.6): its plan has an empty `setups` list, and the option `setups` changes nothing.
`import freemocap` does not import this module: the two names load it on first use. The level `quick` always runs these
nine checks in this order: `build-identity`, `spawn-child`, `bundle-imports`, `data-folder`, `posthoc-session`,
`realtime-session`, `preview-payload`, `install-facts` and `blender`. No check is skipped for time: `QUICK_TARGET_SECONDS`
is a target and the plan's estimate, not a limit (ADR-RCP7). The list of all check names with
their levels is `specs/certify-checks.yaml` (skellycertify ADR-J96E, ADR-DDP1).

`build-identity` reads the version, the commit and the tree state of the build (`package`), with `tree_check`,
`tree_rule` and `dependencies` (format 1.11.0, 3.2). It passes when each is valid. Else it is `record-only` with the
first evidence reason, also `tree-not-checked` or `dependency-modified` (format 7.1 statement 3). `spawn-child` starts a `spawn` child that imports the
modules of the bundle (`BUNDLE_MODULES`). `bundle-imports` gives the result of these imports (`import-failed`) and
whether each module came from the bundle. `data-folder` writes and reads a probe file in the data folder, at both
levels. `install-facts` is `record-only`: it records facts of the install folder and of the paths. At `quick`,
`blender` is `record-only`: it records the Blender version, or `not-installed`.

The level `full` (fifth grilling, "Full benchmark") is the end-to-end post-hoc benchmark on the freemocap sample
recording: `data-folder` (write access only), `recording` (the archive `<sha256>.zip` in the shared test media folder,
report format 2.8, downloaded only when absent; extracted and cut to `BENCHMARK_FRAMES` frames in freemocap's work folder
`<base data folder>/certify/benchmark`), one `posthoc:<label>` for each EP and GPU that skellytracker's full plan runs and
the CPU, each in its own spawn child through the app's post-hoc session (`MocapPipeline`, as `posthoc-session`), then
`blender` (the app's Blender export of one finished recording, only when Blender is installed). The pairs run in the
staging order: no reviewed pass first, then the known-fastest (the first reviewed pair in skellytracker's preference
order), then the CPU, then the rest. A pair runs only when skellytracker's status calls it usable after skellytracker's
own run (a pass in this run or a reviewed pass, and no failed check here). Timings are summary items of the group
`benchmark` (ms/frame and FPS of each stage, measured by the post-hoc session's `PerformanceReport` and read with the
dataset tools' `parse_performance` and `normalized_stages`); a slow result never fails. ms/frame is the stage's total time
over the run divided by the synchronized frames, so it is the time of one frame set, one frame of each camera of the
recording (three in the sample; format 3.7), and FPS is frame sets per second. With `remove_data` (the app passes
it only when the earlier packages succeeded), a run with no failed check and no cancel removes the work folder, and the
archive when this run downloaded it.

`posthoc-session` (report format 2.7 rule 3) proves freemocap's side around the tracker, in its own spawn child: the app's
post-hoc session (`MocapPipeline`, as the backend starts it) reads a 3-frame video of skellytracker's test frames, hands each frame
to skellytracker's run and writes the observations to the recording's Parquet file, from which the check reads the run
record back. skellytracker's own quick run proves its pipeline on these frames.

`realtime-session` (the same rule; owner, Q57) runs in a fresh copy of the app started just for the check
(`_app_command("--certify-realtime")`, `realtime_session_main`): freemocap's pub/sub accepts a realtime pipeline only
in a main process, and certify runs in a child. The copy starts the app's realtime session (`RealtimePipelineManager`,
the default settings) on a stand-in camera group (`system/certify/stand_in_cameras.py`): skellycam's group shared memory
with no camera, into which it writes the test frames one at a time. It passes once a frame after frame 0 is tracked
(frame 0 can be untracked: the models load slower than the aggregator waits), ends after `REALTIME_TRACKED` tracked
frames, and names the EP each model ran on. It ends its session itself when its stdin closes (a cancel, or its parent
is gone). The two session checks run one after the other.

`preview-payload` is `record-only`. It runs the app's preview payload builder
(`encode_group_payload`) on `PREVIEW_FRAMES` frame sets of the stand-in camera group, with skellytracker's test frames.
The group has one camera, so a frame set is one frame. The check runs two cases: `upright` (the JPEG goes through) and
`rotated` (90 degrees: the builder decodes, turns and encodes the JPEG again). Its numbers are `frame_sets`, `limit_ms`
and, for each case, `<case>_median_ms`, `<case>_max_ms`, `<case>_median_bytes` and `<case>_max_bytes`: the build time and
the payload bytes of one frame set. It answers this question: does the preview payload of one frame set build in one
frame period at 30 fps on this system? A median above `PREVIEW_LIMIT_MS` (33.33 ms) gives the reason
`over-frame-period`. The check never fails the system. When the owner sets a pass rule for the preview payload, the check becomes a judged check.

Each check of freemocap's own module has `module` set to the name of its part (`COMPONENTS`; a `posthoc:<label>` check
has the EP's name) and, when it ran, one summary item of the group `component` with its result (format 1.5.0, 3.7). A
check that did not run has no item, except Blender when it is not installed: its item is `skipped` with `not-installed`
(format 1.6.0, 3.7), at both levels.

`test_media` (format 1.6.0, 3.9) names each file that a check of the run used, with the SHA-256 of the bytes it used:
skellytracker's `quick_frames.zip` (once) when `posthoc-session` or `realtime-session` started its session on them
(`pass`, `fail`, or cancelled while it ran) or `preview-payload` read them, from the shared test media folder
(`shared`) when it holds the file, else the package's own (`bundled`), the file skellytracker's run reads too (`certify_frames()` reads only a file whose
SHA-256 is the one of skellytracker's record), and `freemocap_sample_data.zip` (`shared`) once the `recording` check has checked the archive's SHA-256.

freemocap's reason codes (report format 5.4), besides the common codes of format 5.3 (`timed-out`, `crashed`,
`bad-output`, `hung-at-exit`, `cancelled`, `interrupted`). `REASON_TEXTS` gives the text for the person of each code
(format 1.12.0, 5.4), which part 8 of the report file shows; an exception class name has the text `EXCEPTION_TEXT`
(owner, Q325):
- `models-missing`: a model file of the tracker is not on this system, so the session check did not run.
- `test-media-missing`: skellytracker's test frames file is absent or its SHA-256 is wrong.
- `spawn-failed`: the spawn child of `spawn-child` gave no answer, so the later checks did not run.
- `import-failed`: a module of the bundle did not import in the spawn child (`numbers.failed` names them).
- `session-failed`: the post-hoc session ended without completing, or the realtime session stopped while it ran.
- `untracked`: the realtime session tracked no frame after frame 0 of the test frames.
- `over-frame-period`: the median build time of the preview payload of one frame set in one case of `preview-payload`
  is above one frame period at 30 fps. The result stays `record-only`.
- `bad-hash`: the recording archive's SHA-256 is not the expected one (format 2.6); a downloaded one is deleted.
- `recording-missing`: the recording was not ready, so the post-hoc benchmarks and the Blender export did not run.
- `ep-not-passed`: skellytracker's status does not call the EP on that GPU usable after its checks of this run.
- `not-installed`: no Blender executable was found ("Blender: not installed"); the benchmark never installs it.
- `reason-lost`: in the report of an interrupted run (`system/certify/crash_record.py`), a check that ended before the
  crash; the progress kept its result, not its reason.
- an exception class name, for example `PermissionError`: the step raised it (never its message).

A check that fails on a caught exception has `facts` (format 1.13.0, 5.8 rule 9 and 5.9): `error`, the class name, and
`hresult`, `errno` or `code` when the error has a number (`_error_facts`); `numbers` keeps the measurements. The report of
an interrupted run gives its crashed check `facts.exit_code` when the exit code of the certify child is known
(`system/certify/crash_record.py`). `failure_facts` of each entry of `specs/certify-checks.yaml` lists the facts that the
check can write. `host.os` has `key`, the OS key of format 3.10 (for example `windows-11-x86_64`), and `distro`, the `ID`
of a Linux distribution; each item of `host.gpus` has `driver_stack` from skellytracker's `probe_host()`.

The hand-in list, with the shapes of skellytracker's (`pending_reports`, `read_report`, `mark_reports`): `certify()`
keeps each report with a check that ended `pass` or `fail` in `<base data folder>/certify/reports/<id>.json`, and its
hand-in state in `<base data folder>/certify/hand-in.json`. A new quick report deletes each older report of a pass that
it repeats, when the person did not hand that report in. `package.commit`, `package.tree_modified` and
`package.tree_rule` (the sha256 of the rule file of the commit) come from `report_file.source_read()`: the values that CI
wrote (`tree_check` `build-file`), else git's in a source checkout under the shared tree rule (`git`; ADR-NAN5), with
`details.tree_read`. An installed or frozen build has no check at run time yet (`none`). `package.dependencies` has one
item for each sibling whose code the run loads (`report_file.SIBLINGS`, and at `full` the Blender add-on): git under
the tree rule of the sibling when it is an editable checkout, else no commit and `tree_check` `none`. Until the commit of a freemocap build is on a pushed branch of
freemocap's public repository (report format 9), the reviewer treats its module as a record only (`commit-not-public`).
"""
import importlib
import importlib.util
import json
import logging
import multiprocessing
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from pathlib import Path
from queue import Empty, Queue

import freemocap

logger = logging.getLogger(__name__)

SCHEMA = "skellycertify.report/1.13.0-alpha.2"  # `summary`: the `component` items, and at `full` the `benchmark` items
SCHEMA_PREFIX = "skellycertify.report/1."
# The text for the person of each reason code of freemocap (format 1.12.0, 5.4): at most 200 characters, only the
# characters of rule 18, and rule 17. `None` would mark a note for the team (no row in part 8); no code is one yet.
REASON_TEXTS = {
    "spawn-failed": "The app could not start its helper process, so the next checks did not run.",
    "import-failed": "A part of the app did not load.",
    "session-failed": "A test session of the app did not finish.",
    "untracked": "The live tracking test did not track the test frames.",
    "over-frame-period": "The camera preview took longer to make than one frame at 30 fps.",
    "bad-hash": "The sample recording that the app downloaded was damaged. Run the check again.",
    "recording-missing": "The sample recording was not ready, so this check did not run.",
    "ep-not-passed": "The tracker checks did not pass on this GPU, so this check did not run.",
    "not-installed": "Blender is not installed.",
    "reason-lost": "The app stopped before the run ended, so the reason is not known.",
    "models-missing": "A tracker model file is not on this system.",
    "test-media-missing": "The test frames file is missing or damaged.",
}
EXCEPTION_TEXT = "The check stopped with an error."  # the text of a code that is an exception class name (owner, Q325)
REPORT_STATES = ("pending", "opened", "covered")  # as skellytracker's: `opened` = issue form opened, `covered` = an issue holds it
REPORT_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$")  # a safe file name only; ids are v4 UUIDs, never parsed
QUICK_CHECKS = ("build-identity", "spawn-child", "bundle-imports", "data-folder", "posthoc-session", "realtime-session",
                "preview-payload", "install-facts", "blender")
FULL_CHECKS = ("data-folder", "recording")  # then one `posthoc:<label>` for each pair, then `blender`
COMPONENTS = {"build-identity": "Build identity", "spawn-child": "Child process", "bundle-imports": "Bundle imports",
              "data-folder": "Data folder", "posthoc-session": "Post-hoc session", "realtime-session": "Realtime session",
              "preview-payload": "Preview payload", "install-facts": "Install facts", "recording": "Sample recording",
              "blender": "Blender"}  # check -> `module` and `component` item name
SAMPLE_RECORDING = {"name": "freemocap_sample_data.zip", "bytes": 166958457, "sha256":
                    "c23d6a24f9ed8cca74bccf171128543d661b47e5780df5b446d60063ac4acf4f"}  # its `source`: catalog.SAMPLE_DATA
# 300 frames (10 s of the 30 fps sample, three cameras): measured on one Windows PC (i7-14700K, RTX 3070, 2026-11-21), the CPU
# pair took 40 s from start to end (post-hoc session 35.8 s, its tracking 82 ms/frame), in the 30 to 60 s that the owner set.
BENCHMARK_FRAMES = 300
BENCHMARK_STAGES = (("inference.process_batch", "inference"), ("graph.load_and_track", "tracking"),
                    ("graph.match_and_triangulate", "triangulation"), ("graph.filter_trajectories", "filtering"),
                    ("graph.reconstruct_skeletons", "reconstruction"), ("graph.save_spatial", "saving"),
                    ("export.channel_exports", "exports"))  # PerformanceReport stage (name prefix) -> `stage` of the item
# Estimates from the same measurement: the download at about 8 MB/s (2.4 s there), the extraction and cut (5.4 s), one
# pair (24 s DirectML on the RTX 3070, 40 s CPU, 67 s DirectML on the UHD 770) and the Blender export (11.6 s).
DOWNLOAD_SECONDS, PREPARE_SECONDS, PAIR_SECONDS, BLENDER_SECONDS = 20, 10, 45, 20
PAIR_TIMEOUT_SECONDS, BLENDER_EXPORT_TIMEOUT_SECONDS = 600, 600
# skellytracker first: it sets ONNX Runtime's telemetry switch before onnxruntime is imported (decision 3).
BUNDLE_MODULES = ("numpy", "cv2", "pyarrow", "av", "scipy", "numba", "skellyforge", "skellytracker", "onnxruntime")
OPTIONAL_MODULES = ("numba",)  # imported only when shipped
SPAWN_TIMEOUT_SECONDS = 120
# A session child ends its pipeline cleanly in 0.6 to 1.3 s after a stop (RTX 3070, DirectML, 2026-11-21). A kill of its
# worker instead counts as an unclean exit of the EP in skellytracker; two in a row mark the EP as failed on this PC.
STOP_GRACE_SECONDS = 1.5
BLENDER_TIMEOUT_SECONDS = 30
QUICK_TARGET_SECONDS = 30  # the target time of the quick module and its plan estimate, not a limit (ADR-RCP7)
POSTHOC_TIMEOUT_SECONDS = 30
POSTHOC_FRAMES = 3
REALTIME_TIMEOUT_SECONDS = 40  # the fresh copy's start, the drive and the clean end
REALTIME_DRIVE_SECONDS = 20  # the copy ends its session itself after this, with `timed-out`
# A copy ends its session in 0.2 to 2.0 s after a stop (the same PC; the inference thread can be loading models). Within
# the job's CANCEL_GRACE_SECONDS (5 s), after which the job ends its whole process tree.
REALTIME_STOP_GRACE_SECONDS = 3
REALTIME_FRAMES = 30  # at most each of skellytracker's test frames
REALTIME_TRACKED = 3  # it ends once this many frames after frame 0 are tracked
PREVIEW_FRAMES = 10  # the frame sets of each case of `preview-payload`
PREVIEW_LIMIT_MS = 33.33  # one frame period at 30 fps: a median above it gives `over-frame-period`
SEMVER = re.compile(r"^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$")
COMMIT = re.compile(r"^[0-9a-f]{40}$")
OS_KEY = re.compile(r"^[a-z0-9][a-z0-9._-]{0,31}-[a-z0-9][a-z0-9._]{0,31}-(x86_64|arm64)$")  # format 1.13.0, 3.10
# The failure facts (format 1.13.0, 5.9) that a check of freemocap writes: `error_numbers()` of a caught exception.
# `record()` moves them from `numbers` to `facts` when the check fails (5.8 rule 9).
FAILURE_FACTS = ("error", "hresult", "errno", "code")


def _check_level(level: str) -> None:
    if level not in ("quick", "full"):
        raise ValueError(f"level must be 'quick' or 'full', not {level!r}")


def opencv_checks_requested() -> bool:
    """The one value that the full benchmark gives skellycam's `certify_plan` and `certify` as `opencv_checks` (ADR-Z7EQ):
    True on macOS and Linux, False on Windows. The start check (quick) never requests the OpenCV checks."""
    return sys.platform != "win32"


def certify_plan(level: str, *, ui_remote: bool | None = None, blender_exe_path: str | None = None,
                 test_media_dir: str | os.PathLike | None = None, remove_data: bool = False, setups=None) -> dict:
    """What `certify(level)` runs: no change outside freemocap's data folder and the test media folder, no question, no
    risk to a device. `total` counts the checks that run. At `quick`: its nine checks, no download, and the target time
    `QUICK_TARGET_SECONDS` as the estimate. At `full`: its checks for the pairs of this system, the sample recording in `downloads`
    when it is not yet in the test media folder, and the measured estimate. It takes the options of `certify` (report
    format 2.2)."""
    _check_level(level)
    if level == "quick":
        return {"package": "freemocap", "kind": level, "seconds_estimate": QUICK_TARGET_SECONDS, "total": len(QUICK_CHECKS),
                "risks": [], "downloads": [], "system_changes": [], "questions": [], "setups": [],
                "details": {"checks": list(QUICK_CHECKS)}}
    pairs = _pairs()
    names = _full_names(pairs)
    present = _archive(test_media_dir).is_file()
    seconds = (0 if present else DOWNLOAD_SECONDS) + PREPARE_SECONDS + PAIR_SECONDS * len(pairs) + \
        (BLENDER_SECONDS if _blender_path(blender_exe_path) else 0)
    return {"package": "freemocap", "kind": level, "seconds_estimate": seconds, "total": len(names), "risks": [],
            "downloads": [] if present else [_download_item()], "system_changes": [], "questions": [], "setups": [],
            "details": {"checks": names}}


def _download_item() -> dict:
    from freemocap.tools.datasets.catalog import SAMPLE_DATA
    return {**SAMPLE_RECORDING, "source": SAMPLE_DATA.url}


def _archive(test_media_dir) -> Path:
    """The sample recording's archive by the name rule of format 2.8; with no test media folder, in freemocap's own."""
    folder = Path(test_media_dir) if test_media_dir is not None else reports_dir().parent / "media"
    return folder / f"{SAMPLE_RECORDING['sha256']}.zip"


def _work() -> Path:
    return reports_dir().parent / "benchmark"


def _full_names(pairs: list[tuple]) -> list[str]:
    return [*FULL_CHECKS, *(f"posthoc:{label}" for label, *_ in pairs), "blender"]


def _pairs() -> list[tuple[str, str, str | None, str]]:
    """`(label, ep key, device key, module)` of each EP and GPU that skellytracker's full plan runs, and of the CPU, in the
    staging order (fifth grilling): no reviewed pass first, then the known-fastest, then the CPU, then the rest. The
    reviewed state is `DeviceCheck.certified`; the known-fastest is the first reviewed pair in the order of `status().eps`,
    which skellytracker gives as its order of preference. Core keeps no EP knowledge of its own."""
    import skellytracker
    from skellytracker.certification import SUMMARY_NAMES, check_label
    from freemocap.core.tracking.execution_providers import execution_provider_status
    details = skellytracker.certify_plan("full")["details"]
    runs = set(details["checks"]) - set(details["not_run"])
    rows = execution_provider_status().eps
    gpu = [(check_label(row.key, check.device_key), row.key, check.device_key, SUMMARY_NAMES.get(row.key, row.key), check.certified)
           for row in rows for check in row.checks if check_label(row.key, check.device_key) in runs]
    cpu = [(check_label(row.key, None), row.key, None, SUMMARY_NAMES.get(row.key, row.key)) for row in rows
           if not row.uses_gpu and row.usable]
    unknown = [pair[:4] for pair in gpu if not pair[4]]
    known = [pair[:4] for pair in gpu if pair[4]]
    return [*unknown, *known[:1], *cpu, *known[1:]]


def _usable_labels() -> set[str]:
    """The labels that skellytracker's status calls usable now: after its checks of this run, its pass or a reviewed pass."""
    from skellytracker.certification import check_label
    from freemocap.core.tracking.execution_providers import execution_provider_status
    rows = execution_provider_status().eps
    return {check_label(row.key, check.device_key) for row in rows for check in row.checks if check.usable} | \
        {check_label(row.key, None) for row in rows if not row.uses_gpu and row.usable}


def _blender_path(blender_exe_path: str | None) -> str | None:
    from freemocap.core.blender.runtime import executable
    try:
        return str(executable(blender_exe_path))
    except ValueError:
        return None


def _import_child(queue, modules: tuple[str, ...]) -> None:
    """The spawn child: import each module of the bundle and answer which failed and whether all came from the bundle."""
    failed, files = [], []
    for name in modules:
        if name in OPTIONAL_MODULES and importlib.util.find_spec(name) is None:
            continue
        try:
            files.append(getattr(importlib.import_module(name), "__file__", None))
        except Exception as error:  # noqa: BLE001 - the class name only
            failed.append(f"{name}-{type(error).__name__}")
    bundle = getattr(sys, "_MEIPASS", None)
    from_bundle = None if bundle is None else all(
        file is not None and Path(file).resolve().is_relative_to(Path(bundle).resolve()) for file in files)
    queue.put({"failed": failed, "from_bundle": from_bundle})


def _spawn_imports(cancelled) -> tuple[dict | None, str | None]:
    return _spawn(_import_child, (BUNDLE_MODULES,), "freemocap-certify-imports", SPAWN_TIMEOUT_SECONDS, cancelled)


_stop = None  # in a spawn child of `_spawn`: the event its parent sets to ask it to end


def _stopping() -> bool:
    return _stop is not None and _stop.is_set()


def _stoppable(target, stop, queue, *args) -> None:
    global _stop  # noqa: PLW0603 - one parent per spawn child
    _stop = stop
    target(queue, *args)


def _spawn(target, args: tuple, name: str, timeout: int | float, cancelled) -> tuple[dict | None, str | None]:
    """Run `target(queue, *args)` in a `spawn` child: (its answer, None) or (None, the reason it gave none). A child that
    is still alive at the end is asked to end (`_stopping()`), and after `STOP_GRACE_SECONDS` killed with the processes
    it started."""
    context = multiprocessing.get_context("spawn")
    queue = context.Queue()
    stop = context.Event()
    child = context.Process(target=_stoppable, args=(target, stop, queue, *args), name=name)
    child.start()
    deadline, answer, reason = time.monotonic() + timeout, None, None
    try:
        while answer is None:
            try:
                answer = queue.get(timeout=0.2)
            except Empty:
                if cancelled():
                    reason = "cancelled"
                elif time.monotonic() > deadline:
                    reason = "timed-out"
                elif not child.is_alive():
                    reason = "crashed"
                if reason:
                    return None, reason
        child.join(timeout=10)
        return (answer, None) if child.exitcode == 0 else (None, "hung-at-exit" if child.is_alive() else "crashed")
    finally:
        if child.is_alive():
            stop.set()
            child.join(timeout=STOP_GRACE_SECONDS)
        if child.is_alive():
            _kill(child.pid, child.kill)
            child.join()


def _kill(pid: int, kill) -> None:
    """`kill()` a child, then each process that it started (a session's worker processes)."""
    import psutil
    try:
        descendants = psutil.Process(pid).children(recursive=True)
    except psutil.Error:
        descendants = []
    kill()
    for process in descendants:
        try:
            process.kill()
        except psutil.Error:
            pass


# - The post-hoc session check, on skellytracker's test frames -

def _models_missing(detector_type: str) -> bool:
    """skellytracker's rule for its own `models-missing`: the pipeline check warns of a missing dependency."""
    from skellytracker.core.pipelines import check_pipeline
    from freemocap.core.tracking.pipeline_runs import load_detector_pipeline
    check = check_pipeline(load_detector_pipeline(detector_type))
    return any(warning.code == "missing_dependency" for warning in check.warnings)


def _posthoc_session(frames: list[bytes], work: Path) -> dict:
    """The app's post-hoc session on a recording of `frames` (JPEG bytes) in `work`, up to its observations (one
    camera: no calibration and no 3D), then the run record that it wrote to the recording's Parquet file."""
    import cv2
    import numpy as np
    from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
    config = PosthocMocapPipelineConfig(stop_stage="observations")  # the app's defaults otherwise
    if _models_missing(config.detector_type):
        return {"result": "not-run", "reason": "models-missing"}
    recording = work / "certify_recording"
    (recording / "synchronized_videos").mkdir(parents=True)
    images = [cv2.imdecode(np.frombuffer(frame, np.uint8), cv2.IMREAD_COLOR) for frame in frames]
    writer = cv2.VideoWriter(str(recording / "synchronized_videos" / "camera_0.avi"), cv2.VideoWriter_fourcc(*"MJPG"), 30.0,
                             images[0].shape[1::-1])
    try:
        for image in images:
            writer.write(image)
    finally:
        writer.release()
    if not _session(recording, config):
        return {"result": "fail", "reason": "session-failed"}
    return {"result": "pass", "reason": None, "numbers": {"frames": len(images), "execution_providers": _providers(recording)}}


def _session(recording: Path, config) -> bool:
    """Run the app's post-hoc session (`MocapPipeline`, as the backend starts it) on `recording`; true when it completed.
    It waits for the worker's end, so its `PerformanceReport` is logged before it returns."""
    from skellycam.core.ipc.process_management.managed_worker import WorkerMode
    from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry
    from skellycam.core.recorders.videos.recording_info import RecordingInfo
    from skellylogs.handlers.websocket_log_queue_handler import create_websocket_log_queue
    from freemocap.core.pipeline.posthoc.mocap_pipeline import MocapPipeline
    from freemocap.core.pipeline.posthoc.pipeline_phases import AggregatorPhase
    create_websocket_log_queue()  # each pipeline's IPC takes the app's log queue; nothing reads it in this child
    if _stopping():
        return False
    flag = multiprocessing.Value("b", False)
    registry = WorkerRegistry(global_kill_flag=flag, worker_mode=WorkerMode.PROCESS)  # as the app's backend makes it
    registry.start_heartbeat()
    try:
        pipeline = MocapPipeline.create(pipeline_id="certify", config=config, worker_registry=registry, global_kill_flag=flag,
                                        recording_info=RecordingInfo(recording_name=recording.name,
                                                                     recording_directory=str(recording.parent)))
        pipeline.start()
        ended = (AggregatorPhase.COMPLETE, AggregatorPhase.FAILED)
        phase = lambda: next((item.phase for item in pipeline.get_progress_messages()  # noqa: E731
                              if item.pipeline_id == pipeline.id), None)
        try:
            while pipeline.alive and phase() not in ended and not _stopping():
                time.sleep(0.02)
            deadline = time.monotonic() + 30
            while pipeline.alive and time.monotonic() < deadline and not _stopping():  # it logs its timings as it ends
                time.sleep(0.02)
        finally:
            pipeline.shutdown()
    finally:
        registry.shutdown_all()
    return phase() == AggregatorPhase.COMPLETE  # the newest message, also one sent just before the worker ended


def _providers(recording: Path) -> dict:
    """The EP of each model of the run, as the session wrote it to the recording's Parquet file."""
    from freemocap.core.recording.parquet_storage.parquet_reader import read_metadata
    from freemocap.system.recording_structure.recording_structure import RecordingStructure
    metadata = read_metadata(path=RecordingStructure(base_directory=recording.parent, recording_name=recording.name).data_parquet_path)
    saved = next(item for name, item in metadata.runs[0].sources.items() if name.startswith("keypoint_model:"))
    return {node: model["execution_provider"] for node, model in saved.definition["skellytracker"]["models"].items()}


def _posthoc_child(queue, frames: list[bytes], work: str) -> None:
    """The spawn child of `posthoc-session`: its answer, `{"result", "reason", "numbers"?}`."""
    try:
        answer = _posthoc_session(frames, Path(work))
    except Exception as error:  # noqa: BLE001 - the class name only: an error text can hold a path
        logger.exception("freemocap's post-hoc session check raised")
        answer = {"result": "fail", "reason": type(error).__name__, "numbers": _error_facts(error)}
    queue.put(answer)


def _frames_media(test_media_dir) -> dict:
    """The `test_media` item (format 3.9) of skellytracker's frames file, from its record (`frames_record`): the SHA-256
    that `certify_frames()` checks the file's bytes against before it gives a frame, and the file it reads: the shared
    folder's when the folder holds it (`dir`), else the package's. shortcut: `frames_record` is in skellytracker's
    `core.eps.certification`, not its top-level interface, which has no such record; switch when it gets one."""
    from skellytracker.core.eps.certification import frames_record
    record = frames_record(test_media_dir)
    return {"name": Path(record["path"]).name, "sha256": record["sha256"], "bytes": record["bytes"],
            "source": "bundled" if record["dir"] is None else "shared"}


def _recording_media(sha256: str, size: int) -> dict:
    # `shared`: the archive in the test media folder (format 2.8); with no folder, the copy in freemocap's own work folder
    return {"name": SAMPLE_RECORDING["name"], "sha256": sha256, "bytes": size, "source": "shared"}


def interrupted_media(checks: list[dict]) -> list[dict]:
    """`test_media` of an interrupted run (`crash_record`): its progress keeps results only, so a session check
    (`posthoc-session`, `realtime-session`) that ended `pass` or `fail` (a crash included) and a `preview-payload` that
    ended `record-only` used the frames, and a passed
    `recording` the checked archive. A cancelled session check is not listed: its progress does not tell whether its
    session had started."""
    from freemocap.system.default_paths import get_test_media_dir
    results = {row.get("name"): row.get("result") for row in checks}
    sample = _recording_media(SAMPLE_RECORDING["sha256"], SAMPLE_RECORDING["bytes"])
    used = any(results.get(name) in ("pass", "fail") for name in ("posthoc-session", "realtime-session")) \
        or results.get("preview-payload") == "record-only"
    return [*([_frames_media(get_test_media_dir())] if used else []),
            *([sample] if results.get("recording") == "pass" else [])]


def _posthoc(cancelled, cleanup: list, media: list, test_media_dir=None) -> tuple[str, str | None, dict | None]:
    """Run `posthoc-session` in its own spawn child, with scratch files in a work folder of freemocap's certify folder that
    is removed afterwards; a removal that fails is a row of `cleanup` (report format 2.5). The frames file, the one
    skellytracker's run reads from `test_media_dir` (else its own), is a row of `media` when the session child got its
    frames and did not answer `not-run` (`models-missing`): a pass, a fail, a crash, or a cancel while it ran."""
    from skellytracker.certification import certify_frames
    from skellytracker.core.eps.certification import FramesUnavailableError
    try:
        item = _frames_media(test_media_dir)  # before the read: the file the frames come from
        frames = certify_frames(test_media_dir)  # hash checked; the quick level downloads nothing
    except FramesUnavailableError:
        return "not-run", "test-media-missing", None
    started = time.monotonic()
    try:
        reports_dir().parent.mkdir(parents=True, exist_ok=True)
        work = tempfile.mkdtemp(prefix="work-", dir=reports_dir().parent)
    except OSError as error:
        return "fail", type(error).__name__, _error_facts(error)
    try:
        answer, reason = _spawn(_posthoc_child, (frames[:POSTHOC_FRAMES], work), "freemocap-certify-posthoc",
                                POSTHOC_TIMEOUT_SECONDS, cancelled)
    finally:
        try:
            shutil.rmtree(work)
        except OSError as error:
            cleanup.append({"name": "posthoc-session:work-folder", "result": "fail", "reason": type(error).__name__})
    if answer is None:
        result, numbers = ("not-run" if reason == "cancelled" else "fail"), None
    else:
        result, reason = answer["result"], answer["reason"]
        numbers = {**answer.get("numbers", {}), "seconds": round(time.monotonic() - started, 3)}
    if answer is None or result != "not-run":  # `_spawn` started the child with the frames before anything could stop it
        media.append(item)
    return result, reason, numbers


# - The realtime session check, in a fresh copy of the app fed the test frames through a stand-in camera group -

def _realtime_session(frames: list[bytes], stopping) -> dict:
    """The app's realtime session (`RealtimePipelineManager` with the default settings, as the backend starts it) on a
    stand-in camera group (`stand_in_cameras.py`) fed `frames` (JPEG bytes) one at a time: each frame is written once the
    result of the one before it was taken, as the backend's frame relay takes it. Frame 0 can come back untracked: the
    models load slower than the aggregator waits for a frame, as in any realtime session today. So it passes once a
    later frame is tracked."""
    import cv2
    import numpy as np
    from skellycam.core.ipc.process_management.managed_worker import WorkerMode
    from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry
    from skellylogs.handlers.websocket_log_queue_handler import create_websocket_log_queue
    from freemocap.core.pipeline.inference_service import InferenceService
    from freemocap.core.pipeline.realtime.capture_group import CaptureGroup
    from freemocap.core.pipeline.realtime.realtime_pipeline_config import RealtimePipelineConfig
    from freemocap.core.pipeline.realtime.realtime_pipeline_manager import RealtimePipelineManager
    from freemocap.system.certify.stand_in_cameras import StandInCameraGroup
    config = RealtimePipelineConfig()  # the app's defaults
    if _models_missing(config.camera_node_config.detector_type):
        return {"result": "not-run", "reason": "models-missing"}
    height, width = cv2.imdecode(np.frombuffer(frames[0], np.uint8), cv2.IMREAD_COLOR).shape[:2]
    create_websocket_log_queue()  # each pipeline's IPC takes the app's log queue; nothing reads it in this copy
    flag = multiprocessing.Value("b", False)
    registry = WorkerRegistry(global_kill_flag=flag, worker_mode=WorkerMode.PROCESS)  # as the app's backend makes it
    registry.start_heartbeat()
    service = InferenceService(worker_registry=registry)
    manager = RealtimePipelineManager(worker_registry=registry, inference_service=service)
    group = StandInCameraGroup(height, width)
    started = time.monotonic()
    try:
        service.start()
        pipeline = manager.create_pipeline(camera_group=CaptureGroup(group, flag), pipeline_config=config)
        providers, tracked = {}, 0
        for number, frame in enumerate(frames):
            group.write(number, frame)
            output = None
            while output is None:
                if stopping():
                    return {"result": "not-run", "reason": "cancelled"}
                if not pipeline.alive:
                    return {"result": "fail", "reason": "session-failed"}
                if time.monotonic() - started > REALTIME_DRIVE_SECONDS:
                    return {"result": "fail", "reason": "timed-out"}
                pipeline.result_ready_event.wait(0.05)
                output = pipeline.get_latest_aggregator_output(if_newer_than=number - 1)
            providers = providers or {model["node"]: model["execution_provider"]
                                      for client in service.provider_status() for model in client["models"]}
            tracked += bool(number) and all(camera.skeleton_observation is not None
                                            for camera in output.camera_node_outputs.values())
            if tracked == REALTIME_TRACKED:
                break
        return {"result": "pass", "reason": None, "numbers": {
            "frames": number + 1, "tracked_frames": tracked, "session_seconds": round(time.monotonic() - started, 3),
            "execution_providers": providers}} if tracked else {"result": "fail", "reason": "untracked"}
    finally:
        try:
            manager.shutdown()
            service.close()
        finally:
            registry.shutdown_all()
            group.close()


def realtime_session_main(test_media_dir: str | None) -> None:
    """The fresh copy of the app that runs `realtime-session` (`python -m freemocap --certify-realtime [<test media
    folder>]`; the built app: `freemocap_server --certify-realtime ...`) and prints its answer as one JSON line. It is a
    main process, as the backend is, so the realtime pipeline's pub/sub accepts it; it starts no server and opens no port
    or camera. Its stdin closing (its parent asks it to end, or is gone) ends its session."""
    import skellytracker
    from skellytracker.certification import certify_frames
    try:
        answer = _realtime_session(certify_frames(test_media_dir)[:REALTIME_FRAMES], _stdin_closed)
    except Exception as error:  # noqa: BLE001 - the class name only: an error text can hold a path
        logger.exception("freemocap's realtime session check raised")
        answer = {"result": "fail", "reason": type(error).__name__, "numbers": _error_facts(error)}
    skellytracker.note_exit_requested()  # it ended its session itself: its end is not an unclean exit of an EP
    print(json.dumps(answer), flush=True)


def _stdin_closed() -> bool:
    """True once the writer of this process's stdin pipe closed it. A peek, never a read: on Windows a thread blocked
    reading the pipe stalls the loading of a DLL in the others (seen: numpy's, at import). Not a pipe: false."""
    if sys.stdin is None:
        return False
    if sys.platform == "win32":
        import _winapi
        import msvcrt
        try:
            _winapi.PeekNamedPipe(msvcrt.get_osfhandle(sys.stdin.fileno()), 0)
        except BrokenPipeError:
            return True
        except OSError:  # a console, not a pipe
            pass
        return False
    import select
    return bool(select.select([sys.stdin], [], [], 0)[0]) and not os.read(sys.stdin.fileno(), 1)


def _app_command(*args: str) -> list[str]:
    """The command of a fresh copy of this app: the built app's executable (its entry point is `freemocap/__main__.py`,
    `freemocap.spec`), else `python -m freemocap` with this interpreter."""
    return [sys.executable, *([] if getattr(sys, "frozen", False) else ["-m", "freemocap"]), *args]


def _fresh_app(command: list[str], timeout: int | float, cancelled) -> tuple[dict | None, str | None]:
    """Run `command` (`_app_command`) and take the JSON line it prints, as `_spawn` takes a child's answer. It is a new
    main process, not a spawn child. A process still alive at the end is asked to end (its stdin is closed), and after
    `REALTIME_STOP_GRACE_SECONDS` killed with the processes it started."""
    child = subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8",
                             errors="replace")
    answers: Queue = Queue()

    def read() -> None:
        for line in child.stdout:
            try:
                value = json.loads(line)
            except ValueError:
                continue
            if isinstance(value, dict) and "result" in value:
                answers.put(value)
    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    deadline, answer, reason = time.monotonic() + timeout, None, None
    try:
        while answer is None:
            try:
                answer = answers.get(timeout=0.2)
            except Empty:
                if cancelled():
                    reason = "cancelled"
                elif time.monotonic() > deadline:
                    reason = "timed-out"
                elif child.poll() is not None:
                    reader.join(timeout=1)  # the answer of a copy that printed it just before it ended
                    answer = None if answers.empty() else answers.get()
                    reason = None if answer else "crashed"
                if reason:
                    return None, reason
        try:
            child.wait(timeout=10)
        except subprocess.TimeoutExpired:
            return None, "hung-at-exit"
        return (answer, None) if child.returncode == 0 else (None, "crashed")
    finally:
        try:
            child.stdin.close()  # a copy still running ends its session
        except OSError:
            pass
        try:
            child.wait(timeout=REALTIME_STOP_GRACE_SECONDS)
        except subprocess.TimeoutExpired:
            _kill(child.pid, child.kill)
            child.wait()


def _realtime(cancelled, media: list, test_media_dir=None) -> tuple[str, str | None, dict | None]:
    """Run `realtime-session` in a fresh copy of the app. The frames file, the one skellytracker's run reads, is a row
    of `media` (once, when `posthoc-session` listed it already) on the rule of `_posthoc`."""
    from skellytracker.certification import certify_frames
    from skellytracker.core.eps.certification import FramesUnavailableError
    try:
        item = _frames_media(test_media_dir)
        certify_frames(test_media_dir)  # hash checked here: the copy reads the same file
    except FramesUnavailableError:
        return "not-run", "test-media-missing", None
    started = time.monotonic()
    command = _app_command("--certify-realtime", *([str(test_media_dir)] if test_media_dir is not None else []))
    answer, reason = _fresh_app(command, REALTIME_TIMEOUT_SECONDS, cancelled)
    if answer is None:
        result, numbers = ("not-run" if reason == "cancelled" else "fail"), None
    else:
        result, reason = answer["result"], answer["reason"]
        numbers = {**answer.get("numbers", {}), "seconds": round(time.monotonic() - started, 3)}
    if (answer is None or result != "not-run") and item not in media:
        media.append(item)
    return result, reason, numbers


def _preview_payload(media: list, test_media_dir=None) -> tuple[str, str | None, dict | None]:
    """Run `preview-payload`: the app's preview payload builder (`encode_group_payload`) on `PREVIEW_FRAMES` frame sets of
    the stand-in camera group (one camera, so one test frame in each set), read from its ring as the preview reads them.
    First upright (the JPEG goes through), then turned 90 degrees (decoded, turned and encoded again). The frames file is a
    row of `media` (once) on the rule of `_posthoc`."""
    import statistics
    import cv2
    import numpy as np
    from skellytracker.certification import certify_frames
    from skellytracker.core.eps.certification import FramesUnavailableError
    from freemocap.core.pipeline.realtime.frame_rings import (attach_readers, close_readers, encode_group_payload,
                                                              read_group_frame)
    from freemocap.system.certify.stand_in_cameras import StandInCameraGroup
    try:
        item = _frames_media(test_media_dir)
        frames = certify_frames(test_media_dir)[:PREVIEW_FRAMES]  # hash checked
    except FramesUnavailableError:
        return "not-run", "test-media-missing", None
    if item not in media:
        media.append(item)
    try:
        height, width = cv2.imdecode(np.frombuffer(frames[0], np.uint8), cv2.IMREAD_COLOR).shape[:2]
        group = StandInCameraGroup(height, width)
        try:
            readers = attach_readers(group.ring_infos)
            try:
                numbers, number = {"frame_sets": len(frames), "limit_ms": PREVIEW_LIMIT_MS}, 0
                for case, rotation in (("upright", 0), ("rotated", 90)):
                    times, sizes = [], []
                    for frame in frames:
                        group.write(number, frame, rotation)
                        reads = read_group_frame(readers, number)
                        started = time.perf_counter()
                        _, payload = encode_group_payload(number, reads, group.ring_infos)
                        times.append((time.perf_counter() - started) * 1000)
                        sizes.append(len(payload))
                        number += 1
                    numbers.update({f"{case}_median_ms": float(f"{statistics.median(times):.4g}"),
                                    f"{case}_max_ms": float(f"{max(times):.4g}"),
                                    f"{case}_median_bytes": statistics.median_low(sizes), f"{case}_max_bytes": max(sizes)})
            finally:
                close_readers(readers)
        finally:
            group.close()
    except Exception as error:  # noqa: BLE001 - the class name only; record-only: it never fails the system
        logger.exception("freemocap's preview payload check raised")
        return "record-only", type(error).__name__, None
    slow = max(numbers["upright_median_ms"], numbers["rotated_median_ms"]) > PREVIEW_LIMIT_MS
    return "record-only", "over-frame-period" if slow else None, numbers


# - The full benchmark on the sample recording -

def _sha256(path: Path) -> str:
    import hashlib
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def _cut(source: Path, target: Path, frames: int, cancelled) -> None:
    """A copy of the recording `source` with its first `frames` frames, in the codec of the sample (MPEG-4, `mp4v`)."""
    import cv2
    from concurrent.futures import CancelledError
    videos = target / "synchronized_videos"
    videos.mkdir(parents=True)
    for file in source.iterdir():
        if file.is_file():  # the calibration TOML and the board
            shutil.copy2(file, target / file.name)
    for video in sorted((source / "synchronized_videos").glob("*.mp4")):
        capture, writer = cv2.VideoCapture(str(video)), None
        try:
            for _ in range(frames):
                if cancelled():
                    raise CancelledError("cancelled")
                ok, image = capture.read()
                if not ok:
                    raise ValueError("the recording has fewer frames than the benchmark")
                if writer is None:
                    writer = cv2.VideoWriter(str(videos / video.name), cv2.VideoWriter_fourcc(*"mp4v"),
                                             capture.get(cv2.CAP_PROP_FPS) or 30.0, image.shape[1::-1])
                writer.write(image)
        finally:
            capture.release()
            if writer is not None:
                writer.release()


def _recording(cancelled, test_media_dir, media: list) -> tuple[str, str | None, dict, Path | None]:
    """The `recording` check: the archive in the test media folder (downloaded when absent, hash checked), extracted and
    cut to `BENCHMARK_FRAMES` frames in a new work folder. `numbers.downloaded` tells the clean-up what this run fetched.
    The archive is a row of `media`, with the SHA-256 computed from its bytes, once that matches."""
    from concurrent.futures import CancelledError
    from freemocap.tools.datasets.catalog import SAMPLE_DATA, download, extract_recording
    archive, numbers = _archive(test_media_dir), {"downloaded": False, "frames": BENCHMARK_FRAMES}
    started = time.monotonic()
    try:
        archive.parent.mkdir(parents=True, exist_ok=True)
        if archive.is_file():
            digest = _sha256(archive)
            if digest != SAMPLE_RECORDING["sha256"]:
                return "fail", "bad-hash", numbers, None  # never used, never removed: it was there before the run
        else:
            partial = archive.with_name(f"{archive.name}.{uuid.uuid4().hex}.part")
            try:
                digest = download(SAMPLE_DATA.url, partial, cancelled)
                if digest != SAMPLE_RECORDING["sha256"]:
                    return "fail", "bad-hash", numbers, None
                os.replace(partial, archive)
            finally:
                partial.unlink(missing_ok=True)  # a partial or wrong file is never kept
            numbers.update(downloaded=True, download_seconds=round(time.monotonic() - started, 3))
        media.append(_recording_media(digest, archive.stat().st_size))
        work = _work()
        if work.exists():
            shutil.rmtree(work)  # the work folder of an earlier run
        work.mkdir(parents=True)
        source = extract_recording(archive, work / "source", "the sample recording")
        _cut(source, work / "recording", BENCHMARK_FRAMES, cancelled)
        shutil.rmtree(work / "source")
        numbers["seconds"] = round(time.monotonic() - started, 3)
        return "pass", None, numbers, work / "recording"
    except CancelledError:
        return "not-run", "cancelled", numbers, None
    except Exception as error:  # noqa: BLE001 - the class name only: an error text can hold a path
        logger.exception("freemocap's benchmark recording could not be prepared")
        return "fail", type(error).__name__, {**numbers, **_error_facts(error)}, None


def _benchmark_session(recording: Path, execution_provider: str, device_key: str | None) -> dict:
    """The app's post-hoc session on the cut recording on one EP and GPU, to its exports (no Blender), with the timings
    of its `PerformanceReport` per stage, read as `machine_benchmarks.py` reads them."""
    from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
    from freemocap.tools.datasets.reporting import normalized_stages, parse_performance
    config = PosthocMocapPipelineConfig(execution_provider=execution_provider, execution_device=device_key,
                                        calibration_toml_path=str(next(recording.glob("*.toml"))), export_to_blender=False)
    if _models_missing(config.detector_type):
        return {"result": "not-run", "reason": "models-missing"}
    lines: list[str] = []
    handler = logging.Handler(logging.INFO)
    handler.emit = lambda record: lines.append(record.getMessage())
    timings = logging.getLogger("freemocap.core.pipeline.performance_report")
    timings.setLevel(logging.INFO)  # a spawn child has no logging set up
    timings.addHandler(handler)
    try:
        if not _session(recording, config):
            return {"result": "fail", "reason": "session-failed"}
    finally:
        timings.removeHandler(handler)
    report = next(report for report in parse_performance(lines) if report["source"] == "structured")
    stages = {name: {"total_s": round(stage["total_s"], 4), "ms_per_frame": stage["amortized_ms_per_frame"],
                     "fps": stage["synchronized_frames_per_second"]} for name, stage in normalized_stages(report)}
    return {"result": "pass", "reason": None, "numbers": {
        "frames": report["frames"], "images": report["images"], "wall_seconds": round(report["elapsed_s"], 3),
        "startup_seconds": (stages.get("inference.session_setup") or {}).get("total_s"), "stages": stages,
        "execution_providers": _providers(recording)}}


def _benchmark_child(queue, recording: str, execution_provider: str, device_key: str | None) -> None:
    try:
        answer = _benchmark_session(Path(recording), execution_provider, device_key)
    except Exception as error:  # noqa: BLE001 - the class name only
        logger.exception("freemocap's post-hoc benchmark raised")
        answer = {"result": "fail", "reason": type(error).__name__, "numbers": _error_facts(error)}
    queue.put(answer)


def _benchmark(cancelled, recording: Path, label: str, execution_provider: str, device_key: str | None):
    """One `posthoc:<label>` check in its own spawn child, on a fresh copy of the cut recording."""
    target = recording.parent / label
    try:
        shutil.copytree(recording, target)
    except OSError as error:
        return "fail", type(error).__name__, _error_facts(error)
    answer, reason = _spawn(_benchmark_child, (str(target), execution_provider, device_key), "freemocap-certify-benchmark",
                            PAIR_TIMEOUT_SECONDS, cancelled)
    if answer is None:
        return ("not-run" if reason == "cancelled" else "fail"), reason, None
    return answer["result"], answer["reason"], answer.get("numbers")


def _blender_child(queue, recording: str, blender: str) -> None:
    """The app's Blender export (`export_to_blender`, the defaults of the post-hoc settings), timed."""
    try:
        from freemocap.core.blender.export_to_blender import export_to_blender
        from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
        config = PosthocMocapPipelineConfig()
        started = time.perf_counter()
        export_to_blender(recording_folder_path=recording, blender_exe_path=blender, open_file_on_completion=False,
                          route=config.blender_import_route, package=config.blender_package,
                          run_id=config.base_run_id, blender_export_config=config.blender_export.model_dump())
        seconds = time.perf_counter() - started
        queue.put({"result": "record-only", "reason": None, "numbers": {"seconds": round(seconds, 3)}})
    except Exception as error:  # noqa: BLE001 - the class name only
        logger.exception("freemocap's Blender export benchmark raised")
        queue.put({"result": "fail", "reason": type(error).__name__, "numbers": _error_facts(error)})


def _blender_export(cancelled, recording: Path, blender: str):
    answer, reason = _spawn(_blender_child, (str(recording), blender), "freemocap-certify-blender",
                            BLENDER_EXPORT_TIMEOUT_SECONDS, cancelled)
    if answer is None:
        return ("not-run" if reason == "cancelled" else "fail"), reason, None
    return answer["result"], answer["reason"], answer.get("numbers")


def _component_items(checks: list[dict]) -> list[dict]:
    """The `component` summary items (format 1.5.0, 3.7): one for each check of freemocap's own module that ran, with its
    result; none for a `not-run` check, except Blender when it is not installed: `skipped` with `not-installed` (1.6.0)."""
    return [{"group": "component", "name": row["module"], "device": None,
             **({"result": row["result"]} if row["result"] != "not-run" else {"result": "skipped", "reason": "not-installed"})}
            for row in checks if row["name"] in COMPONENTS and (row["result"] in ("pass", "fail", "record-only")
                                                                or (row["name"], row["reason"]) == ("blender", "not-installed"))]


def _benchmark_items(checks: list[dict], pairs: list[tuple], frames: int) -> list[dict]:
    """The `benchmark` summary items (format 3.7): each stage of each passed pair, then the Blender export."""
    from skellytracker.core.eps import evidence
    from skellytracker.core.system.host import gpu_device_keys
    gpus = dict(gpu_device_keys())
    rows = {row["name"]: row for row in checks}
    items = []
    for label, _, device_key, module in pairs:
        row = rows[f"posthoc:{label}"]
        if row["result"] != "pass":
            continue
        device = evidence.gpu_id(gpus.get(device_key)) if device_key else None
        for prefix, stage in BENCHMARK_STAGES:
            timed = next((value for name, value in row["numbers"]["stages"].items() if name.startswith(prefix)), None)
            if timed and timed["ms_per_frame"] is not None and timed["fps"] is not None:
                items.append({"group": "benchmark", "name": module, "device": device, "stage": stage,
                              "ms_per_frame": round(timed["ms_per_frame"], 3), "fps": round(timed["fps"], 3)})
    blender = rows.get("blender") or {}
    if blender.get("result") == "record-only" and (blender.get("numbers") or {}).get("seconds"):
        seconds = blender["numbers"]["seconds"]
        items.append({"group": "benchmark", "name": "Blender", "device": None, "stage": "export",
                      "ms_per_frame": round(1000 * seconds / frames, 3), "fps": round(frames / seconds, 3)})
    return items


def remove_benchmark_data(downloaded: bool, test_media_dir) -> list[dict]:
    """Remove the work folder, and the archive when this run downloaded it; a removal that fails is a `cleanup` row."""
    rows = []
    for name, path in (("work-folder", _work()), *((("recording", _archive(test_media_dir)),) if downloaded else ())):
        try:
            if path.is_dir():
                shutil.rmtree(path)
            else:
                path.unlink(missing_ok=True)
        except OSError as error:
            rows.append({"name": f"benchmark:{name}", "result": "fail", "reason": type(error).__name__})
    return rows


def _identity(full: bool = False) -> tuple[dict, list[str], dict]:
    """`package` with `tree_check`, `tree_rule` and `dependencies` (format 1.11.0, 3.2), the reasons it gives
    (format 7.1 statement 3) and `details` with `tree_read` (ADR-NAN5). `full`: the run is at the level full, so the
    Blender add-on is a dependency too."""
    from freemocap.system.certify import report_file
    commit, modified, tree_rule, tree_read = report_file.source_read()
    check = report_file.tree_check(modified, tree_read)
    dependencies = [dict(item) for item in report_file.dependencies(
        report_file.FULL_SIBLINGS if full else report_file.SIBLINGS)]
    package = {"name": "freemocap", "version": freemocap.__version__, "commit": commit, "tree_modified": modified,
               "tree_check": check, "tree_rule": tree_rule, "dependencies": dependencies}
    reasons = [code for code, bad in (
        ("no-version", not SEMVER.match(str(package["version"]))),
        ("no-commit", not COMMIT.match(str(package["commit"]))),
        ("modified-tree", modified is not False),
        ("tree-not-checked", modified is False and check not in report_file.PROVED),
        ("dependency-modified", any(item["tree_modified"] is not False or item["tree_check"] not in report_file.PROVED
                                    for item in dependencies))) if bad]
    return package, reasons, {"tree_read": tree_read}


def _error_facts(error: BaseException) -> dict:
    """The facts of a caught exception (format 5.8 rule 3): `error`, its class name, and its error number (`hresult`,
    `errno` or `code`) when it has one; never its message. skellytracker's `error_numbers()` gives the same facts."""
    from skellytracker.core.errors import error_numbers
    return error_numbers(error)


def _os_key(host, arch: str) -> tuple[str | None, str | None]:
    """`(key, distro)` of `host.os` (format 1.13.0, 3.3 and 3.10): the OS key, for example `windows-11-x86_64`, and the
    `ID` of a Linux distribution. It is the rule of skellytracker's `_os_key()` (private there), so both packages give
    one key on one system. A part that the host does not give, and a key of another form, give `None`."""
    from freemocap.system.certify.report_file import REASON_RE
    distro, build = None, str(host.os_build or "")
    if host.os_name == "Windows":
        name, version = "windows", ("11" if int(build) >= 22000 else "10") if build.isdigit() else None
    elif host.os_name == "Darwin":
        name, version = "macos", build.split(".")[0]
    else:
        try:
            release = platform.freedesktop_os_release()
        except OSError:
            return None, None
        name = release.get("ID", "").lower()
        version = release.get("VERSION_ID", "rolling").lower().replace("-", "_")
        distro = name if REASON_RE.match(name) else None
    key = f"{name}-{version}-{arch}"
    return (key if version and OS_KEY.match(key) else None), distro


def _host() -> dict:
    from skellytracker.core.eps import evidence
    from skellytracker.core.system.host import probe_host
    host = probe_host()
    arch = host.arch.lower()
    arch = {"amd64": "x86_64", "x64": "x86_64", "aarch64": "arm64"}.get(arch, arch)
    key, distro = _os_key(host, arch)

    def whole_mib(size):  # format 1.10.0, 3.3: each memory value rounded down to a whole MiB
        return size if size is None else size // 2**20 * 2**20

    return {"os": {"name": "macOS" if host.os_name == "Darwin" else host.os_name, "release": host.os_release,
                   "version": host.os_version, "build": host.os_build, "label": host.os_label,
                   "arch": arch, "key": key, "distro": distro},
            "cpu": {"name": host.cpu_name}, "memory_bytes": whole_mib(host.memory_total_bytes),
            "gpus": [{"vendor": gpu.vendor, "name": gpu.name, "id": evidence.gpu_id(gpu), "driver_stack": gpu.driver_stack,
                      "driver_version": gpu.driver_version, "vram_bytes": whole_mib(gpu.vram_total_bytes),
                      "shared_memory_bytes": whole_mib(gpu.shared_memory_bytes)}  # format 1.6.0, 3.3: DXGI's value; None off Windows
                     for gpu in host.gpus]}  # as skellytracker's: the benchmark's GPU names


def _install_dir() -> Path:
    return Path(sys.executable).parent if getattr(sys, "frozen", False) else Path(freemocap.__file__).parent


def _data_folder() -> tuple[str, str | None, dict]:
    from freemocap.system.default_paths import get_default_freemocap_base_folder_path
    base = Path(get_default_freemocap_base_folder_path())
    try:
        base.mkdir(parents=True, exist_ok=True)
        probe = base / f".certify-{uuid.uuid4().hex}"
        probe.write_bytes(b"freemocap")
        same = probe.read_bytes() == b"freemocap"
        probe.unlink()
        numbers = {"free_bytes": shutil.disk_usage(base).free}
        return ("pass", None, numbers) if same else ("fail", "bad-output", numbers)
    except OSError as error:
        return "fail", type(error).__name__, _error_facts(error)


def _install_facts(ui_remote: bool | None) -> dict:
    from freemocap.system.default_paths import get_default_freemocap_base_folder_path
    install = _install_dir()
    paths = [str(install), get_default_freemocap_base_folder_path(), str(Path.home())]
    user_root = Path(os.environ.get("LOCALAPPDATA") or Path.home()).resolve()
    return {"install_dir_writable": os.access(install, os.W_OK),
            "per_user_install": install.resolve().is_relative_to(user_root) if getattr(sys, "frozen", False) else None,
            "path_has_space": any(" " in path for path in paths),
            "path_non_ascii": any(not path.isascii() for path in paths),
            "ui_remote": ui_remote}


def _blender(cancelled, blender_exe_path: str | None = None) -> tuple[str, str | None, dict]:
    from freemocap.core.blender.runtime import executable, run_external
    try:
        blender = executable(blender_exe_path)  # the path chosen in Blender settings, else the best guess
    except ValueError:
        return "not-run", "not-installed", {"found": False}
    try:
        found = run_external([str(blender), "--version"], timeout=BLENDER_TIMEOUT_SECONDS, cancelled=cancelled,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace")
    except Exception as error:  # noqa: BLE001 - timed out, cancelled or did not start: a record only
        return "record-only", type(error).__name__, {"found": True}
    match = re.search(r"Blender (\d+)\.(\d+)\.(\d+)", found.stdout or "")
    major, minor, patch = map(int, match.groups()) if match else (None, None, None)
    return "record-only", None, {"found": True, "version_major": major, "version_minor": minor, "version_patch": patch}


def certify(level: str, progress=None, cancel=None, *, ui_remote: bool | None = None,
            blender_exe_path: str | None = None, test_media_dir: str | os.PathLike | None = None,
            remove_data: bool = False, abandon=None, setups=None) -> dict:
    """Run freemocap's checks of `level` and return the module report. A check never raises; a cancel makes each check
    that did not end `not-run` with `cancelled`. `abandon` (format 1.6.0, 2.4; an object with `is_set()`, as `cancel`):
    the caller is gone; the run stops as for a cancel, wins over it, and keeps no report in the hand-in list.
    `ui_remote`: whether the UI runs on another machine (None: unknown). `blender_exe_path`: the path chosen in Blender settings, if any. `test_media_dir`: the shared test media folder
    (format 2.8). `remove_data`: at `full`, remove the benchmark data after a run with no failed check and no cancel.
    `setups` (format 1.8.0, 2.6): freemocap has no setup check, so it changes nothing. `seconds` (format 1.10.0, 3.1)
    is the length of the whole run."""
    _check_level(level)
    begun = time.monotonic()
    created = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    package, reasons, details = _identity(level == "full")
    pairs = _pairs() if level == "full" else []
    by_name = {f"posthoc:{label}": (label, key, device_key, module) for label, key, device_key, module in pairs}
    names = QUICK_CHECKS if level == "quick" else _full_names(pairs)
    checks = [{"name": name, "result": None, "reason": None, "module": by_name[name][3] if name in by_name else COMPONENTS[name]}
              for name in names]
    recording, usable, numbers_of = None, None, {}
    cleanup: list[dict] = []
    media: list[dict] = []  # `test_media`: each test media file that a check used
    abandoned = lambda: abandon is not None and abandon.is_set()  # noqa: E731
    cancelled = lambda: (cancel is not None and cancel.is_set()) or abandoned()  # noqa: E731

    def send(state: str, step: str | None) -> None:
        nonlocal progress
        if progress is None:
            return
        try:
            progress({"package": "freemocap", "kind": level, "state": state, "step": step and {"name": step},
                      "checks": [{"name": row["name"], "result": row["result"], "reason": row["reason"]} for row in checks],
                      "done": sum(row["result"] is not None for row in checks), "total": len(checks), "seconds_left": None})
        except Exception:  # noqa: BLE001 - the contract: stop calling it and continue the run
            progress = None

    def record(row: dict, result: str, reason: str | None, numbers: dict | None = None) -> None:
        numbers = dict(numbers or {})  # a failed check has its failure facts in `facts`, not in `numbers` (5.8 rule 9)
        facts = {name: numbers.pop(name) for name in FAILURE_FACTS if name in numbers} if result == "fail" else {}
        row.update(result=result, reason=reason, **({"numbers": numbers} if numbers else {}), **({"facts": facts} if facts else {}))

    send("starting", None)
    stopped = None  # the reason of every later check once the run cannot go on
    for row in checks:
        if stopped is None and cancelled():
            stopped = "cancelled"
        if stopped is not None:
            record(row, "not-run", stopped)
            continue
        send("running", row["name"])
        name = row["name"]
        if name == "recording":
            result, reason, numbers, recording = _recording(cancelled, test_media_dir, media)
            numbers_of["recording"] = numbers
            record(row, result, reason, numbers)
            if reason == "cancelled":
                stopped = "cancelled"
        elif name in by_name:
            label, key, device_key, _ = by_name[name]
            if usable is None and recording is not None:
                usable = _usable_labels()  # read once, after skellytracker's checks of this run
            if recording is None:
                record(row, "not-run", "recording-missing")
            elif label not in usable:
                record(row, "not-run", "ep-not-passed")
            else:
                record(row, *_benchmark(cancelled, recording, label, key, device_key))
                if row["reason"] == "cancelled":
                    stopped = "cancelled"
        elif name == "blender" and level == "full":
            blender = _blender_path(blender_exe_path)
            done = next((recording.parent / by_name[other["name"]][0] for other in checks  # a finished recording
                         if other["name"] in by_name and other["result"] == "pass"), None) if recording else None
            if blender is None:
                record(row, "not-run", "not-installed")
            elif done is None:
                record(row, "not-run", "recording-missing")
            else:
                record(row, *_blender_export(cancelled, done, blender))
                if row["reason"] == "cancelled":
                    stopped = "cancelled"
        elif name == "build-identity":
            record(row, "record-only" if reasons else "pass", reasons[0] if reasons else None,
                   {"evidence_reasons": list(reasons)})
        elif name == "spawn-child":
            started = time.monotonic()
            answer, reason = _spawn_imports(cancelled)
            record(row, "pass" if answer else "not-run" if reason == "cancelled" else "fail", reason,
                   {"seconds": round(time.monotonic() - started, 3)})
            if answer is None:
                stopped = "cancelled" if reason == "cancelled" else "spawn-failed"
        elif name == "bundle-imports":
            record(row, "fail" if answer["failed"] else "pass", "import-failed" if answer["failed"] else None,
                   {"failed": answer["failed"], "from_bundle": answer["from_bundle"]})
        elif name == "data-folder":
            record(row, *_data_folder())
        elif name in ("posthoc-session", "realtime-session"):
            record(row, *(_posthoc(cancelled, cleanup, media, test_media_dir) if name == "posthoc-session"
                          else _realtime(cancelled, media, test_media_dir)))
            if row["reason"] == "cancelled":
                stopped = "cancelled"
        elif name == "preview-payload":
            record(row, *_preview_payload(media, test_media_dir))
        elif name == "install-facts":
            record(row, "record-only", None, _install_facts(ui_remote))
        elif name == "blender":
            result = _blender(cancelled, blender_exe_path)
            if cancelled():
                stopped = "cancelled"
                record(row, "not-run", stopped)
            else:
                record(row, *result)
    if stopped == "cancelled":
        reasons.append("cancelled")
    if level == "full" and remove_data and stopped is None and not any(row["result"] == "fail" for row in checks):
        cleanup += remove_benchmark_data(bool(numbers_of.get("recording", {}).get("downloaded")), test_media_dir)
    report = {"schema": SCHEMA, "id": str(uuid.uuid4()), "package": package, "kind": level, "created_utc": created,
              "seconds": round(time.monotonic() - begun, 1), "host": _host(), "checks": checks, "cleanup": cleanup,
              "test_media": media, "details": details,
              "evidence": {"valid": not reasons, "reasons": reasons},
              "summary": _component_items(checks) + (_benchmark_items(checks, pairs, BENCHMARK_FRAMES) if level == "full" else [])}
    if not abandoned():
        keep_report(report)
    send("done", None)
    return report


def keep_report(report: dict) -> None:
    """Keep a module report with a `pass` or `fail` check in freemocap's hand-in list, unchanged. skellycam's reports
    are kept here too, until skellycam has its own store; a report with no `id` gets a new file name."""
    if not any(isinstance(row, dict) and row.get("result") in ("pass", "fail") for row in report.get("checks") or ()):
        return
    try:
        _write_json(reports_dir() / f"{report.get('id') or uuid.uuid4()}.json", report)
        _prune_reports()
    except OSError:  # a data folder that cannot be written is the `data-folder` check's result, not a crash
        logger.warning("The certify report of %s could not be kept", (report.get("package") or {}).get("name"),
                       exc_info=True)


# - The hand-in list (the shapes of skellytracker's `pending_reports`, `read_report` and `mark_reports`) -

# shortcut: a lock in this process only, while the start check's child prunes and the server may mark at once. Upgrade
# to a file lock if that race ever matters (only an older pass that a newer pass repeats can be pruned then).
_store_lock = threading.Lock()


def reports_dir() -> Path:
    from freemocap.system.default_paths import get_default_freemocap_base_folder_path
    return Path(get_default_freemocap_base_folder_path()) / "certify" / "reports"


def _marks_path() -> Path:
    return reports_dir().parent / "hand-in.json"


def _read_json(path: Path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def _write_json(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp")
    temporary.write_text(json.dumps(value, indent=1) + "\n", encoding="utf-8")
    os.replace(temporary, path)


def _marks() -> dict:
    marks = _read_json(_marks_path())
    return marks if isinstance(marks, dict) else {}


def pending_reports(include_handed_in: bool = False) -> list[dict]:
    """freemocap's reports that the person did not hand in, the oldest first; with `include_handed_in`, each report in
    each state. Each row is `{"report_id", "package", "kind", "created_utc", "has_failure", "evidence_valid", "state",
    "reference"}`; `package` is the report's own (a crash record keeps skellytracker's interrupted run here too)."""
    marks, rows = _marks(), []
    for path in sorted(reports_dir().glob("*.json")):
        report = _read_json(path)
        if not isinstance(report, dict) or not str(report.get("schema")).startswith(SCHEMA_PREFIX) or not REPORT_ID.match(path.stem):
            continue
        results = {check.get("result") for check in report.get("checks", ()) if isinstance(check, dict)}
        if not results & {"pass", "fail"}:
            continue
        mark = marks.get(path.stem) if isinstance(marks.get(path.stem), dict) else {}
        state = mark.get("state") if mark.get("state") in REPORT_STATES else "pending"
        if state == "pending" or include_handed_in:
            rows.append({"report_id": path.stem, "package": str((report.get("package") or {}).get("name") or "freemocap"),
                         "kind": report.get("kind"), "created_utc": report.get("created_utc"),
                         "has_failure": "fail" in results, "evidence_valid": bool((report.get("evidence") or {}).get("valid")),
                         "state": state, "reference": mark.get("reference") if state != "pending" else None})
    return sorted(rows, key=lambda row: (row["created_utc"] or "", row["report_id"]))


def read_report(report_id: str) -> dict:
    """The module report of a row of `pending_reports()`, unchanged. An id that is not a report here raises `ValueError`."""
    report = _read_json(reports_dir() / f"{report_id}.json") if REPORT_ID.match(str(report_id)) else None
    if not isinstance(report, dict) or not str(report.get("schema")).startswith(SCHEMA_PREFIX):
        raise ValueError(f"{report_id!r} is not a report of this host")
    return report


def mark_reports(report_ids, state: str, *, reference: str | None = None) -> None:
    """Set the hand-in state: `covered` (an issue holds them, `reference` its address), `opened` (the person saved the
    file and opened the issue form) or `pending` ("Not sent": back in the list, no reference). An unknown state, an id
    that is not a report here, or a reference with `pending` raises `ValueError` and changes nothing."""
    if isinstance(report_ids, str):
        raise ValueError("report_ids is a list of report ids")
    if state not in REPORT_STATES:
        raise ValueError(f"the state must be one of {', '.join(REPORT_STATES)}, not {state!r}")
    if state == "pending" and reference is not None:
        raise ValueError("a pending report has no reference")
    ids = list(dict.fromkeys(report_ids))
    for report_id in ids:
        read_report(report_id)
    with _store_lock:
        marks = _marks()
        for report_id in ids:
            if state == "pending":
                marks.pop(report_id, None)
            else:
                marks[report_id] = {"state": state, "reference": reference}
        _write_json(_marks_path(), marks)


def _prune_reports() -> None:
    """Delete each older quick report of a pass whose passed checks newer passes repeat (as skellytracker's). A report
    stays when it has a failed check, when the person handed it in, or when it is not of the level `quick`."""
    with _store_lock:
        marks, found = _marks(), []
        for path in reports_dir().glob("*.json"):
            report = _read_json(path)
            if not isinstance(report, dict) or not str(report.get("schema")).startswith(SCHEMA_PREFIX) \
                    or path.stem in marks or report.get("kind") != "quick":
                continue
            checks = [check for check in report.get("checks", ()) if isinstance(check, dict)]
            passed = {check.get("name") for check in checks if check.get("result") == "pass"}
            if passed and not any(check.get("result") == "fail" for check in checks):
                found.append((str(report.get("created_utc") or ""), path.stem, path, passed))
        newer: set = set()
        for _, _, path, passed in sorted(found, key=lambda item: item[:2], reverse=True):
            if passed <= newer:
                try:
                    path.unlink()
                except OSError:
                    pass
            newer |= passed


def module_result(report: dict) -> tuple[str, str | None]:
    """A module report's result by the section rule (any fail, else any pass, else record-only, else not-run); a
    cancelled run is `not-run`. The reason is the first failed check's name, or the reason code of a run that did not run."""
    reasons = (report.get("evidence") or {}).get("reasons") or []
    if "cancelled" in reasons or not report.get("checks"):
        return "not-run", "cancelled" if "cancelled" in reasons else "no-check"
    for result in ("fail", "pass", "record-only", "not-run"):
        row = next((row for row in report.get("checks", ()) if row.get("result") == result), None)
        if row is not None:
            return result, row.get("name") if result == "fail" else row.get("reason") if result == "not-run" else None
    return "not-run", None  # rows with no result: not a report of this format
