"""The start check (decisions 12 to 15 and 17): every package's quick check of this machine, and whether the UI needs it.

The UI needs it while freemocap's OS-level item has no reviewed row and no local quick pass for the current version set
(freemocap, skellycam, skellytracker), some package's quick plan has a check to run (report format 2.6: `total` above 0),
and no start check finished in this server session (decision 14: any finished check, pass or fail, releases the UI; a
cancel does not). Only freemocap's item counts; skellycam's and skellytracker's results never keep the UI locked, and
GPU EPs never do (decision 15).

`run_start_check` runs in the quick check's spawn child: skellycam's `certify("quick")` (it opens each detected camera
and records a test take), freemocap's own checks, then skellytracker's `certify("quick")` with no EP named (every GPU EP
with no reviewed row, the field-test ones included: a pass is their opt-in, decision 17). A pass of freemocap's checks is
recorded under `<base data folder>/certify/start-check.json`, and so is a start check that crashed in freemocap's own
part (`crash_record.recover`). `run_full_check` runs the full benchmark in the same child, every package's level full in
turn. skellycam keeps no reports, so freemocap keeps them in its hand-in list (`keep_report`).
"""
import importlib.metadata
import json
import logging
import platform
import re
from functools import cache
from pathlib import Path

import freemocap

logger = logging.getLogger(__name__)

# Decision 12: the reviewed rows "this OS is certified for freemocap", each from a `full` report reviewed on an issue:
# {"os_name", "os_release", "os_arch", "build_family", "freemocap": "<major>.<minor>", "kind": "full", "issue", "reviewed"}.
# A new freemocap minor or OS build family needs a new row. None is reviewed yet.
REVIEWED_OS_ROWS: tuple[dict, ...] = ()
KEY_FIELDS = ("os_name", "os_release", "os_arch", "build_family", "freemocap")


@cache  # read every few seconds by the status refresh; neither changes while the backend runs
def os_key() -> dict:
    """The key of a reviewed row for this machine and freemocap version. The build family is the Windows build (one per
    feature update), the macOS major version, or the Linux distribution and version."""
    from skellytracker.core.system.host import probe_host
    host = probe_host()
    if host.os_name == "Linux":
        release = platform.freedesktop_os_release()
        family = f"{release.get('ID', 'linux')}-{release.get('VERSION_ID', '')}"
    elif host.os_name == "Darwin":
        family = str(host.os_build or "").split(".")[0]
    else:
        family = str(host.os_build)
    return {"os_name": host.os_name, "os_release": host.os_release, "os_arch": host.arch.lower(), "build_family": family,
            "freemocap": ".".join(freemocap.__version__.split(".")[:2])}


@cache
def version_set() -> dict:
    def version(name: str) -> str | None:
        try:
            return importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            return None
    return {"freemocap": freemocap.__version__, "skellycam": version("skellycam"), "skellytracker": version("skellytracker")}


def record_path() -> Path:
    from freemocap.system.certify.relay import certify_folder
    return certify_folder() / "start-check.json"


def _has_checks() -> bool:
    """Some package's quick plan has a check to run: the app never asks for a run that checks nothing (format 2.6, 2.7)."""
    from freemocap.certification import certify_plan
    if certify_plan("quick")["total"] > 0:
        return True
    try:
        import skellytracker
        return skellytracker.certify_plan("quick")["total"] > 0
    except Exception:  # noqa: BLE001 - an unreadable plan must not keep the app "still starting"; ask as before
        logger.exception("skellytracker's quick plan could not be read")
        return True


def start_check_needed(*, crash_skips: bool = True) -> bool:
    """No reviewed row matches this machine, no local pass was recorded for the current version set, and some package's
    quick plan has a check to run. A crash marker for the current version set (`record_crash`) counts as a pass only
    with `crash_skips`: it skips the start check, but the full benchmark needs a real pass (owner, Q79)."""
    key = os_key()
    if any(row.get("kind") == "full" and all(row.get(name) == key[name] for name in KEY_FIELDS) for row in REVIEWED_OS_ROWS):
        return False
    try:
        record = json.loads(record_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        record = None
    if isinstance(record, dict) and record.get("versions") == version_set() and (crash_skips or "crashed" not in record):
        return False
    return _has_checks()


def record_pass(report: dict) -> None:
    """Keep freemocap's passed module report with the version set and the OS key (decision 13)."""
    _write_record({"report": report})


def record_crash(check: str | None) -> None:
    """A start check that crashed in freemocap's own part (owner, Q59), or whose freemocap check failed or crashed in a
    run that ended normally (owner, Q80; also when freemocap's `certify()` raised: `check` is then the exception's class
    name), is not asked for again until a package version changes; its report stays in
    the hand-in list, the Certification button still runs the check and a later pass overwrites the marker."""
    _write_record({"crashed": check})


def _write_record(entry: dict) -> None:
    path = record_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps({"versions": version_set(), "os": os_key(), **entry}, indent=1), encoding="utf-8")
    temporary.replace(path)


# Owner, Q314: reason codes that are notes for the FreeMoCap team only. A camera whose only non-pass checks carry them
# shows to the user as a pass; the report file keeps them. `focus-not-settable` is not here: the report cannot tell if
# the camera has auto focus (the focus step stops before it reads that), so it stays a reason.
INFO_CODES = frozenset({"not-built", "same-model", "no-native-jpeg", "no-sequence", "no-quick-sync", "no-auto-focus",
                        "auto-off-as-found", "focus-before-unknown"})


def camera_presentation(report: dict) -> tuple:
    """How the dialog shows skellycam's cameras (owner, Q312, Q313, Q316, Q318; ADR-3BJ7): `(outcome, cameras)`, or
    `()` when the row shows its result as before. A camera is not usable when its summary item is `fail` or `partial`
    with a reason that is not in `INFO_CODES` (its first failed check, else its first not-run check with a reason), or
    `skipped` because it is busy (`camera-in-use`). A `pass` or reviewed camera, or one with only `INFO_CODES`, passed.
    The outcome is `fail` when no camera passed and a camera that is not usable has a failed check, else `warning`;
    `pass` when no camera is unusable and only checks with `INFO_CODES` failed. A failed check of no unusable camera
    keeps the result as before. The report keeps every `fail`."""
    from freemocap.certification import module_result
    from freemocap.core.streaming.message_model import StartCheckCamera
    result = module_result(report)[0]
    cameras = [item for item in report.get("summary") or () if isinstance(item, dict) and item.get("group") == "camera"]
    checks = [check for check in report.get("checks") or () if isinstance(check, dict)]
    if not cameras or result not in ("pass", "fail"):
        return ()

    def problem(item: dict) -> tuple | None:  # (reason, failed) of a camera that is not usable
        if item.get("result") == "skipped":
            return ("camera-in-use", False) if item.get("reason") == "busy" else None
        if item.get("result") not in ("fail", "partial"):
            return None
        own = [check for check in checks if check.get("module") == item.get("name") and check.get("reason") not in INFO_CODES]
        row = next((check for check in own if check.get("result") == "fail"), None) or next(
            (check for check in own if check.get("result") == "not-run" and check.get("reason")), None)
        return (row.get("reason"), row.get("result") == "fail") if row else None

    problems = {str(item.get("name")): problem(item) for item in cameras}
    unusable = {name: found for name, found in problems.items() if found is not None}
    if any(check.get("result") == "fail" and check.get("reason") not in INFO_CODES and check.get("module") not in unusable
           for check in checks):
        return ()
    if not unusable:
        return ("pass", ()) if result == "fail" else ()
    passed = len(unusable) < len(problems)
    outcome = "fail" if not passed and any(failed for _, failed in unusable.values()) else "warning"
    return outcome, tuple(StartCheckCamera(name, reason) for name, (reason, _) in unusable.items())


def run_start_check(progress, cancel, *, ui_remote: bool | None, blender_exe_path: str | None = None, own_certify=None,
                    certify=None, camera_certify=None) -> tuple:
    """Each package's quick check in turn; `("start", ((package, result, reason), ...))`, and skellycam's row also has
    `((), outcome, cameras)` when the dialog shows its cameras (`camera_presentation`). A module that raises is
    `error` with the exception class name; after a cancel the next module is `not-run` with `cancelled`. Each gets the
    shared test media folder; the quick level downloads and writes nothing in it, and skellytracker reads its own frames
    file when the folder does not hold it (format 2.8). skellycam's test takes go to `<base data folder>/certify`."""
    from freemocap.certification import certify as freemocap_certify, keep_report, module_result
    from freemocap.system.certify.relay import certify_folder
    from freemocap.system.default_paths import get_test_media_dir
    media = get_test_media_dir()
    results = []
    try:  # skellycam's result writes no marker and keeps no lock, as skellytracker's (ADR-7RFY)
        if camera_certify is None:
            from skellycam import certify as camera_certify
        report = camera_certify("quick", progress, cancel, test_media_dir=media, recording_folder=str(certify_folder()))
        keep_report(report)
        shown = camera_presentation(report)
        results.append(("skellycam", *module_result(report), *(((), *shown) if shown else ())))
    except Exception as error:  # noqa: BLE001 - the class name only: an error text can hold a path
        logger.exception("skellycam's quick check raised")
        results.append(("skellycam", "error", type(error).__name__))
    if cancel.is_set():
        results.append(("freemocap", "not-run", "cancelled"))
    else:
        try:
            report = (own_certify or freemocap_certify)("quick", progress, cancel, ui_remote=ui_remote,
                                                     blender_exe_path=blender_exe_path, test_media_dir=media)
            own = module_result(report)
            results.append(("freemocap", *own))
            if own[0] == "pass":
                record_pass(report)
            elif own[0] == "fail":  # its first failed check (owner, Q80); the other packages' failures write no marker
                record_crash(own[1])
        except Exception as error:  # noqa: BLE001 - the class name only: an error text can hold a path
            logger.exception("freemocap's own quick check raised")
            results.append(("freemocap", "error", type(error).__name__))
            record_crash(type(error).__name__)  # as a `fail` (coordinator's reading of Q80)
    if cancel.is_set():
        results.append(("skellytracker", "not-run", "cancelled"))
    else:
        try:
            if certify is None:
                from skellytracker import certify
            results.append(("skellytracker", *module_result(certify("quick", progress, cancel, test_media_dir=media))))
        except Exception as error:  # noqa: BLE001
            logger.exception("skellytracker's quick check raised")
            results.append(("skellytracker", "error", type(error).__name__))
    return "start", tuple(results)


# Owner, Q62: a full benchmark's failed JPEG checks and timings are reported only. They are known by the shape of their
# names (report format 3.6: `<label>:jpeg`, `<label>:jpeg:<name>` and `<label>:pipeline-<n>`, which never change the
# pair's roll-up check), never by an EP's name.
REPORTED_ONLY = re.compile(r"^[^:]+:(?:jpeg(?::.+)?|pipeline-\d+)$")


def full_result(report: dict) -> tuple[str, str | None, tuple[str, ...]]:
    """A package's result at level full: `module_result`, except that when every failed check is reported only, the
    result of its other checks and the names of those failed checks."""
    from freemocap.certification import module_result
    checks = [check for check in report.get("checks") or () if isinstance(check, dict)]
    failed = [str(check.get("name")) for check in checks if check.get("result") == "fail"]
    reported = tuple(name for name in failed if REPORTED_ONLY.match(name))
    if not failed or len(reported) < len(failed):
        return (*module_result(report), ())
    return (*module_result({**report, "checks": [check for check in checks if check.get("result") != "fail"]}), reported)


def run_full_check(progress, cancel, *, remove_data: bool, blender_exe_path: str | None = None, own_certify=None,
                   certify=None, camera_certify=None) -> tuple:
    """Each package's level full in the run order (fifth grilling): skellycam, skellytracker, then freemocap;
    `("full", ((package, result, reason, reported_only), ...))` (`full_result`), and skellycam's row also has
    `outcome, cameras` when the dialog shows its cameras (`camera_presentation`). Each gets the shared test media folder and nothing that
    overrides its own staging. A package whose full plan has no check does not run; after a cancel each later package is
    `not-run` with `cancelled`. `remove_data`: the person's choice to remove the benchmark data after a successful run;
    freemocap, which runs last, gets it only when every earlier package succeeded (skellytracker downloads and keeps
    nothing, and reads its own frames file when the shared folder does not hold one). `blender_exe_path`: the path chosen in Blender settings, for
    freemocap's Blender export (None: the best guess). skellycam's run gets `opencv_checks=opencv_checks_requested()`, as
    its plan does (ADR-Z7EQ)."""
    from freemocap.certification import certify as freemocap_certify, certify_plan, keep_report, opencv_checks_requested
    from freemocap.system.certify.relay import certify_folder
    from freemocap.system.default_paths import get_test_media_dir
    media = get_test_media_dir()

    def camera(level, progress, cancel):
        from skellycam import certify as skellycam_certify
        report = (camera_certify or skellycam_certify)(level, progress, cancel, test_media_dir=media,
                                                        recording_folder=str(certify_folder()),
                                                        opencv_checks=opencv_checks_requested())
        keep_report(report)
        return report

    def tracker(level, progress, cancel):
        from skellytracker import certify as skellytracker_certify
        return (certify or skellytracker_certify)(level, progress, cancel, test_media_dir=media)

    def own(level, progress, cancel):
        succeeded = all(result in ("pass", "record-only") for _, result, *_ in results)
        return (own_certify or freemocap_certify)(level, progress, cancel, test_media_dir=media,
                                                  blender_exe_path=blender_exe_path, remove_data=remove_data and succeeded)

    results = []
    for package, run in (("skellycam", camera), ("skellytracker", tracker), ("freemocap", own)):
        if cancel.is_set():
            results.append((package, "not-run", "cancelled"))
            continue
        if package == "freemocap" and certify_plan("full", test_media_dir=media, blender_exe_path=blender_exe_path)["total"] == 0:
            continue
        try:
            report = run("full", progress, cancel)
            shown = camera_presentation(report) if package == "skellycam" else ()
            results.append((package, *full_result(report), *shown))
        except Exception as error:  # noqa: BLE001 - the class name only: an error text can hold a path
            logger.exception("%s's full level raised", package)
            results.append((package, "error", type(error).__name__))
    return "full", tuple(results)
