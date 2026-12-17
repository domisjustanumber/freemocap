"""freemocap's side of the certify checks of `skellycam/certify_app`: its packages in their run order, its job of one EP
on one GPU, and its EP and GPU parts of the `certification` state.

The start check runs skellycam, freemocap, then skellytracker (`start_check_job`); the full benchmark runs skellycam,
skellytracker, then freemocap (`full_check_job`). Each runs in the check's spawn child, so each is a module-level
function. The quick check of one EP on one GPU (F9) runs skellytracker's `certify("quick", progress, cancel,
execution_providers=[key], device=device_key, pipeline=P)` with P the user's detector pipeline (`ep_pair_job`).
`QuickCheckManager` is the shared `CheckManager` with freemocap's parts: skellytracker's `eps.status()` (the EP items and
Auto), the result of the last EP check, the words of an EP pack hold, and the rows of the full benchmark of one EP on
one GPU.
"""
import logging
import socket
from collections.abc import Callable
from dataclasses import dataclass

from skellycam.certify_app.quick_check import CheckManager, StartRefused, _full_rows
from skellycam.certify_app.start_check import PackageRun, run_full_check, run_start_check
from freemocap.core.streaming.message_model import (
    CertificationAuto,
    CertificationHost,
    CertificationItem,
    CertificationPair,
    CertificationResult,
    CertificationRunRow,
    CertificationSnapshot,
    PendingReport,
    PipelineHold,
)

logger = logging.getLogger(__name__)


def refuse_unavailable_execution_provider(execution_provider: str | None, device_key: str | None) -> None:
    """F4: refuse a run start on a chosen EP and GPU that skellytracker refuses (`EpUnavailableError`), with the EP key,
    the device key of the refused GPU, its reason code and its check facts, so the UI can offer the quick check. Auto
    (None) is not checked here: it runs only what can start. Nothing switches to CPU.

    A refusal of the check rule names the GPU, also when no device was chosen; `reason_code` is that GPU's
    (`DeviceCheck.reason_code`: the check rule's code, or the EP state's, e.g. `not-installed`), else the EP row's. An
    unknown key is left to the run, as before.
    """
    if execution_provider in (None, "auto"):
        return
    from skellytracker.core import eps
    from skellytracker.core.errors import EpRequestError, EpUnavailableError
    try:
        eps.check_start(execution_provider, device=device_key)
    except EpRequestError:
        return
    except EpUnavailableError as error:
        device_key = error.device_key or device_key
        row = next((row for row in eps.status().eps if row.key == execution_provider), None)
        check = next((check for check in row.checks if check.device_key == device_key), None) if row else None
        raise StartRefused(409, {
            "code": "execution-provider-unavailable", "message": error.message,
            "execution_provider": execution_provider, "device_key": device_key,
            "reason_code": error.reason_code or (check.reason_code if check else row.reason_code if row else None),
            "check": None if check is None else {"certified": check.certified, "local_result": check.local_result,
                                                 "local_cause": check.local_cause, "usable": check.usable}}) from None


def _what(pair: CertificationPair, items: tuple[CertificationItem, ...] = ()) -> str:
    """The check in words: the EP and GPU by skellytracker's labels when its status has the pair, else by their keys."""
    item = next((item for item in items
                 if (item.execution_provider, item.device_key) == (pair.execution_provider, pair.device_key)), None)
    return (f"the quick check of {item.label if item else pair.execution_provider} on "
            f"{item and item.device_name or pair.device_key}")


def row_group(package: str) -> Callable[[str], str]:
    """The row of a full benchmark check: for skellytracker one per EP on a GPU and one for the CPU, by the label
    before the first `:` of its check names; for freemocap one per check; one for any other package."""
    if package == "skellytracker":
        return lambda name: name.split(":")[0]
    if package == "freemocap":
        return lambda name: name
    return lambda name: package


def row_pair(name: str, package: str, items: tuple) -> tuple[str | None, str | None] | None:
    """The EP key and device key of a row of skellytracker, or of a `posthoc:<label>` row of freemocap, by
    skellytracker's label of the pair; None for any other row."""
    if not (package == "skellytracker" or name.startswith("posthoc:")):
        return None
    label = name.split(":")[-1]
    key, device_key = label.split("@")[0], None
    if "@" in label:
        from skellytracker.certification import check_label
        device_key = next((item.device_key for item in items
                           if item.execution_provider == key and check_label(key, item.device_key) == label), None)
    return key, device_key


def full_rows(message: dict, items: tuple[CertificationItem, ...]) -> tuple[CertificationRunRow, ...]:
    """A full benchmark's progress rows of one package's progress message, by freemocap's rows."""
    return _full_rows(message, items, row_group, row_pair)


def _report_result(report: dict) -> tuple[str, str | None]:
    """The EP check's result and reason: the one check whose name has no `:` (decision 9's reader rule), or from report
    format 1.11.0 the one whose name ends with `:pair` (skellycertify ADR-J96E)."""
    row = next((row for row in report.get("checks", ()) if ":" not in str(row.get("name"))
                or str(row.get("name")).endswith(":pair")), None)
    if row is None:
        reasons = (report.get("evidence") or {}).get("reasons") or [None]
        return "not-run", reasons[0]
    return str(row.get("result")), row.get("reason")


def ep_pair_job(progress, cancel, wrap, *, execution_provider: str, device_key: str | None, detector_type: str,
                certify=None) -> tuple:
    """The quick check of one EP on one GPU in the check's child: `(result, reason)` (`_report_result`). `certify`
    replaces `skellytracker.certify` (a module-level function, for tests)."""
    if certify is None:
        from skellytracker import certify
    from freemocap.core.tracking.pipeline_runs import load_detector_pipeline
    report = wrap(certify)("quick", progress, cancel, execution_providers=[execution_provider], device=device_key,
                           pipeline=load_detector_pipeline(detector_type))
    return _report_result(report)


def _certifies(wrap, certify, own_certify, camera_certify) -> tuple:
    """skellycam's, freemocap's and skellytracker's `certify`, each given `abandon` (`wrap`); the stand-ins replace the
    real ones (module-level functions, for tests)."""
    from freemocap.certification import certify as freemocap_certify
    if certify is None:
        from skellytracker import certify
    if camera_certify is None:
        from skellycam import certify as camera_certify
    return wrap(camera_certify, True), wrap(own_certify or freemocap_certify), wrap(certify)


def start_check_job(progress, cancel, wrap=lambda certify, cameras_part=False: certify, *, ui_remote: bool | None = None,
                    blender_exe_path: str | None = None, cameras: list[str] | None = None, only_cameras: bool = False,
                    own_certify=None, certify=None, camera_certify=None) -> tuple:
    """freemocap's start check: skellycam, freemocap, then skellytracker at level quick (`run_start_check`). Each gets
    the shared test media folder; the quick level downloads and writes nothing in it, and skellytracker reads its own
    frames file when the folder does not hold it (format 2.8). skellycam's test takes go to `<base data folder>/certify`,
    and freemocap keeps skellycam's reports in its hand-in list. skellycam checks the cameras of `cameras` (certify
    labels; None: each camera) and fills `wedged_out`; `only_cameras` runs only its part ("Check now")."""
    from skellycam.certify_app.app import certify_folder
    from freemocap.system.default_paths import get_test_media_dir
    media = get_test_media_dir()
    camera, own, tracker = _certifies(wrap, certify, own_certify, camera_certify)
    wedged = set()
    return run_start_check(progress, cancel, (
        PackageRun("skellycam", lambda level, progress, cancel, earlier: camera(
            level, progress, cancel, cameras=cameras, test_media_dir=media, recording_folder=str(certify_folder()),
            wedged_out=wedged), keep_report=True, cameras=True, wedged_out=wedged),
        PackageRun("freemocap", lambda level, progress, cancel, earlier: own(
            level, progress, cancel, ui_remote=ui_remote, blender_exe_path=blender_exe_path, test_media_dir=media)),
        PackageRun("skellytracker", lambda level, progress, cancel, earlier: tracker(
            level, progress, cancel, test_media_dir=media)),
    ), only_cameras=only_cameras)


def full_check_job(progress, cancel, wrap=lambda certify, cameras_part=False: certify, *, remove_data: bool = False,
                   blender_exe_path: str | None = None, own_certify=None, certify=None, camera_certify=None) -> tuple:
    """freemocap's full benchmark: skellycam, skellytracker, then freemocap at level full (`run_full_check`, fifth
    grilling). Each gets the shared test media folder and nothing that overrides its own staging. freemocap does not run
    when its full plan has no check. `remove_data`: the person's choice to remove the benchmark data after a successful
    run; freemocap, which runs last, gets it only when every earlier package succeeded (skellytracker downloads and keeps
    nothing, and reads its own frames file when the shared folder does not hold one). `blender_exe_path`: the path chosen
    in Blender settings, for freemocap's Blender export (None: the best guess). skellycam's run gets
    `opencv_checks=opencv_checks_requested()`, as its plan does (ADR-Z7EQ)."""
    from freemocap.certification import certify_plan, opencv_checks_requested
    from skellycam.certify_app.app import certify_folder
    from freemocap.system.default_paths import get_test_media_dir
    media = get_test_media_dir()
    camera, own, tracker = _certifies(wrap, certify, own_certify, camera_certify)
    wedged = set()

    def freemocap_full(level, progress, cancel, earlier):
        succeeded = all(result in ("pass", "record-only") for _, result, *_ in earlier)
        return own(level, progress, cancel, test_media_dir=media, blender_exe_path=blender_exe_path,
                   remove_data=remove_data and succeeded)

    return run_full_check(progress, cancel, (
        PackageRun("skellycam", lambda level, progress, cancel, earlier: camera(
            level, progress, cancel, test_media_dir=media, recording_folder=str(certify_folder()),
            opencv_checks=opencv_checks_requested(), wedged_out=wedged), keep_report=True, cameras=True,
            wedged_out=wedged),
        PackageRun("skellytracker", lambda level, progress, cancel, earlier: tracker(
            level, progress, cancel, test_media_dir=media)),
        PackageRun("freemocap", freemocap_full, skip=lambda: certify_plan(
            "full", test_media_dir=media, blender_exe_path=blender_exe_path)["total"] == 0),
    ))


def plans(level: str, blender_exe_path: str | None = None, cameras: list[str] | None = None) -> tuple[dict, ...]:
    """Each package's plan in its run order: skellycam, freemocap, then skellytracker at quick; skellycam, skellytracker,
    then freemocap at full. `cameras`: the camera labels of a start check (None: each camera)."""
    import skellycam
    import skellytracker
    from freemocap.certification import certify_plan, opencv_checks_requested
    if level == "quick":
        return skellycam.certify_plan(level, cameras=cameras), certify_plan(level), skellytracker.certify_plan(level)
    from freemocap.system.default_paths import get_test_media_dir
    media = get_test_media_dir()  # the full run's shared test media folder (format 2.8)
    return (skellycam.certify_plan(level, opencv_checks=opencv_checks_requested()),
            skellytracker.certify_plan(level, test_media_dir=media),
            certify_plan(level, test_media_dir=media, blender_exe_path=blender_exe_path))


def has_checks() -> bool:
    """freemocap's or skellytracker's quick plan has a check to run."""
    from freemocap.certification import certify_plan
    if certify_plan("quick")["total"] > 0:
        return True
    try:
        import skellytracker
        return skellytracker.certify_plan("quick")["total"] > 0
    except Exception:  # noqa: BLE001 - an unreadable plan must not keep the app "still starting"; ask as before
        logger.exception("skellytracker's quick plan could not be read")
        return True


def record_provider_failure(check: str) -> None:
    """Store a crashed check of an EP on a GPU (`<ep>@<device>` or one of its `:` parts) as the failed quick check of
    that pair, by skellytracker's own writer; the CPU and freemocap's checks have no pair."""
    label = check.split(":")[0]
    if "@" not in label:
        return
    key = label.split("@")[0]
    from skellytracker.certification import check_label, record_failed_pair
    from skellytracker.core.system.host import gpu_device_keys, probe_host
    for device_key, _ in gpu_device_keys(probe_host()):
        if check_label(key, device_key) == label:
            try:
                record_failed_pair(key, device_key)
            except ValueError:  # an EP or GPU this system no longer has (removed since the crash): nothing to store
                logger.warning("The crashed check %s names no EP and GPU of this system", check)


def on_crash(record: dict, crashed: str | None) -> None:
    """At level quick a crashed check of an EP on a GPU fails its pair; at level full only a crashed probe or video check
    does, as a failure of either does (fifth grilling)."""
    if crashed is not None and (record.get("level") == "quick" or crashed.endswith((":probe", ":video"))):
        record_provider_failure(crashed)


def status_parts(status, pending: list[dict]) -> tuple[CertificationHost, tuple[CertificationItem, ...],
                                                       CertificationAuto, tuple[PendingReport, ...]]:
    """The parts of the `certification` field that come from skellytracker's `eps.status()` and the hand-in list."""
    host = CertificationHost(name=socket.gethostname(), os=status.host.os_label or status.host.os_name)
    items = tuple(CertificationItem(execution_provider=row.key, label=row.label, device_key=check.device_key,
                                    device_name=check.name, certified=check.certified, local_result=check.local_result,
                                    local_cause=check.local_cause, usable=check.usable, reason_code=check.reason_code,
                                    reason=row.reason)
                  for row in status.eps for check in row.checks)
    performance = status.performance
    auto = CertificationAuto(execution_provider=performance.chosen.ep_key, device_key=performance.chosen.device_key,
                             needs_check=tuple(CertificationPair(c.ep_key, c.device_key)
                                               for c in performance.skipped if c.needs_check))
    reports = tuple(PendingReport(report_id=row["report_id"], has_failure=bool(row["has_failure"])) for row in pending)
    return host, items, auto, reports


def read_status_parts():
    from skellycam.certify_app.relay import hand_in_reports
    from freemocap.core.tracking.execution_providers import execution_provider_status
    return status_parts(execution_provider_status(), hand_in_reports())  # freemocap's and skellytracker's


@dataclass
class QuickCheckManager(CheckManager):
    """The shared check manager with freemocap's EP and GPU parts."""
    read_status: object = read_status_parts
    last_result: CertificationResult | None = None
    certify: object = None  # tests only: a module-level stand-in for `skellytracker.certify`
    own_certify: object = None  # tests only: a module-level stand-in for freemocap's own `certify`
    camera_certify: object = None  # tests only: a module-level stand-in for `skellycam.certify`

    def item_ended(self, pair: CertificationPair, result: tuple) -> None:
        self.last_result = CertificationResult(pair.execution_provider, pair.device_key, *result)

    def describe_item(self, pair: CertificationPair, items: tuple) -> str:
        return _what(pair, items)

    def item_job(self, pair: CertificationPair, options: dict) -> tuple:
        return ep_pair_job, {"execution_provider": pair.execution_provider, "device_key": pair.device_key,
                             "detector_type": options["detector_type"], "certify": self.certify}

    def job_options(self, level: str, options: dict) -> dict:
        options = {key: value for key, value in options.items() if key != "detector_type"}
        return {**options, "own_certify": self.own_certify, "certify": self.certify,
                "camera_certify": self.camera_certify}

    def row_group(self, package: str) -> Callable[[str], str]:
        return row_group(package)

    def row_pair(self, name: str, package: str, items: tuple) -> tuple[str | None, str | None] | None:
        return row_pair(name, package, items)

    def ep_name(self, key: str) -> str:
        """An EP's name by skellytracker's label in the cached status, else its key (owner, Q74)."""
        return next((item.label for item in self.items if item.execution_provider == key and item.label), key)

    def hold_text(self, hold: PipelineHold) -> str:
        """An EP pack's hold by its EP's name (owner, Q74), an open camera group by what the person does, any other by
        its kind and id."""
        if hold.kind == "cameras":  # the group id means nothing to the person
            return "the open cameras (press Close to turn them off)"
        return f"the provider pack install or remove of {self.ep_name(hold.id)}" if hold.kind == "ep-pack" \
            else super().hold_text(hold)

    def refuse_for_claims(self, kind: str) -> None:
        for hold in self.claims:  # an EP pack install or remove refuses every start too (F16, H1); see ep_packs.py
            if hold.kind == "ep-pack":
                raise StartRefused(409, {
                    "code": "ep-pack-running", "execution_provider": hold.id,
                    "message": f"An install or remove of the {self.ep_name(hold.id)} EP is running; the {kind} start was "
                               "refused. "
                               "Start again when it ends."})

    def snapshot(self, holds: tuple[PipelineHold, ...]) -> CertificationSnapshot | None:
        shared = self.shared_state(holds)
        if shared is None:
            return None
        _, items, auto, _ = self._parts
        return CertificationSnapshot(host=shared.host, run=shared.run, last_result=self.last_result, items=items,
                                     auto=auto, gpu_held_by=shared.gpu_held_by, pending_reports=shared.pending_reports,
                                     start_required=shared.start_required, start_results=shared.start_results,
                                     full_results=shared.full_results, full_rows=shared.full_rows,
                                     unchecked_cameras=shared.unchecked_cameras, camera_results=shared.camera_results,
                                     reporting_enabled=shared.reporting_enabled)
