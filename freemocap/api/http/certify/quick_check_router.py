"""The quick check of one EP on one GPU (F9), the start check of every package (decisions 13 to 17) and the full
benchmark (fifth grilling): their plans, starts and cancel.

The running check, its progress and every EP's state ride the `certification` field of `app_state`. A refusal answers
this request with the current reason (other work runs, a check runs, the EP cannot run here); nothing is queued.
`admitted` is the route side of the busy rule for the starts that have no admission point in the application.
"""
from dataclasses import asdict
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
from freemocap.core.tracking.pipeline_runs import RtmposePipeline
from freemocap.core.streaming.message_model import CertificationPair, CertificationRun
from freemocap.system.certify.quick_check import StartRefused

quick_check_router = APIRouter(prefix="/certify", tags=["Certification"])

_DEFAULTS = CameraNodeConfig()


def _admission(kind_of):
    def dependency(request: Request):
        from freemocap.app.freemocap_application import get_freemocap_app
        kind = kind_of(request)
        try:
            checks = None if kind is None else get_freemocap_app().quick_checks
        except RuntimeError:  # no application, so no quick check (routers served on their own, as in tests)
            checks = None
        if checks is None:
            yield
            return
        try:
            claim = checks.claim(kind)
        except StartRefused as error:
            raise HTTPException(status_code=error.status, detail=error.detail) from None
        try:
            yield
        finally:
            checks.release(claim)
    return Depends(dependency)


def admitted(kind: str):
    """A route dependency: refuse this start of work with `quick-check-running` while a check runs, else hold its
    claim for the request so a check admitted meanwhile is refused (H1, H2)."""
    return _admission(lambda request: kind)


# The skellycam routes that start work; closing, stopping and pausing stay allowed. A Detect activates the cameras, so
# the start check and the full benchmark refuse it (ADR-D5NG; `QuickCheckManager.refuse_pipeline_start`).
_CAMERA_STARTS = {"/camera/group/apply": "cameras", "/camera/group/all/record/start": "recording",
                  "/camera/detect": "detect"}


def _refuse_hung_cameras(app) -> None:
    """ADR-D5NG: refuse the start check and the full benchmark while skellycam keeps a camera whose mode read hung. The only
    read of `hung_camera_ids`, a plain field of skellycam's manager and not a decided host API field: read, never set."""
    hung = sorted(str(camera_id) for camera_id in app.camera_group_manager.hung_camera_ids)
    if hung:
        raise HTTPException(status_code=409, detail={
            "code": "camera-not-responding", "camera_ids": hung,
            "message": f"A camera stopped responding ({', '.join(hung)}). Replug it. If the check is still refused, "
                       "start FreeMoCap again."})
camera_starts_admitted = _admission(lambda request: next(
    (kind for path, kind in _CAMERA_STARTS.items() if request.url.path.endswith(path)), None))


class QuickCheckPlan(BaseModel):
    """skellytracker's `certify_plan("quick")` for one EP on one GPU."""
    seconds_estimate: int = Field(description="A one-off upper estimate of the whole check, in seconds.")
    downloads: list[dict]
    checks: list[str] = Field(description="skellytracker's name of each EP check.")
    not_run: dict[str, str] = Field(description="The EP checks that cannot run, with skellytracker's reason code.")


class QuickCheckRequest(BaseModel):
    execution_provider: str = Field(description="skellytracker's EP key.")
    device_key: str = Field(description="skellytracker's device key of the GPU (the Device row's choice).")
    detector_type: Literal["rtmpose", "mediapipe"] = _DEFAULTS.detector_type
    rtmpose_pipeline: RtmposePipeline = _DEFAULTS.rtmpose_pipeline
    # An old client's `rtmpose_model_name` is an unknown field, which pydantic's default `extra="ignore"` drops.


class QuickCheckPairState(BaseModel):
    execution_provider: str
    device_key: str | None


class QuickCheckRunRow(BaseModel):
    """A full benchmark's progress row (`CertificationRunRow`)."""
    name: str
    package: str
    execution_provider: str | None
    device_key: str | None
    state: str
    result: str | None
    reason: str | None = Field(default=None, description="`cancelled` for a check that a cancel stopped, else the reason that its progress gave (freemocap's), or null.")


class QuickCheckRunState(BaseModel):
    """The running check, as the `certification.run` field of `app_state` carries it."""
    level: str
    items: list[QuickCheckPairState]
    state: str
    done: int
    total: int | None
    seconds_estimate: int | None
    rows: list[QuickCheckRunRow] = Field(default_factory=list, description="Level full only: one row per EP and GPU.")

    @classmethod
    def of(cls, run: CertificationRun) -> "QuickCheckRunState":
        return cls(level=run.level, items=[QuickCheckPairState(execution_provider=item.execution_provider,
                                                               device_key=item.device_key) for item in run.items],
                   state=run.state, done=run.done, total=run.total, seconds_estimate=run.seconds_estimate,
                   rows=[QuickCheckRunRow(**asdict(row)) for row in run.rows])


class QuickCheckCancel(BaseModel):
    run: QuickCheckRunState | None = Field(description="The check that was asked to stop; null when none was running.")


def _plan(execution_provider: str, device_key: str) -> dict:
    import skellytracker
    from skellytracker.core.errors import EpRequestError
    try:
        return skellytracker.certify_plan("quick", execution_providers=[execution_provider], device=device_key)
    except EpRequestError as error:  # an unknown or reserved EP key, or a device key that is not a GPU of this host
        raise HTTPException(status_code=400, detail={"code": "unknown-ep-or-device", "message": str(error)}) from None


@quick_check_router.get("/quick_check/plan")
def get_quick_check_plan(execution_provider: str, device_key: str) -> QuickCheckPlan:
    """What the quick check of one EP on one GPU would run, its estimate, and why a part cannot run here."""
    plan = _plan(execution_provider, device_key)
    details = plan.get("details") or {}
    return QuickCheckPlan(seconds_estimate=plan["seconds_estimate"], downloads=plan["downloads"],
                          checks=details.get("checks", []), not_run=details.get("not_run", {}))


@quick_check_router.post("/quick_check", status_code=202, responses={
    400: {"description": "`unknown-ep-or-device`"},
    409: {"description": "`pipelines-running` (with `gpu_held_by`: any work, not only pipelines), "
                         "`quick-check-running`, or `cannot-run` (with skellytracker's `reason_code`)"}})
def start_quick_check(request: QuickCheckRequest) -> QuickCheckRunState:
    """Start the quick check of one EP on one GPU with the person's detector pipeline, in a child process.

    Refused while other work runs (a pipeline, recording, connected cameras, a sync or export job) or another check
    runs; follow it in `app_state.certification.run`. When it ends, `certification.items` shows skellytracker's
    stored result and `certification.last_result` how it ended."""
    from freemocap.app.freemocap_application import get_freemocap_app
    app = get_freemocap_app()
    pair = CertificationPair(request.execution_provider, request.device_key)
    plan = _plan(request.execution_provider, request.device_key)
    not_run = (plan.get("details") or {}).get("not_run") or {}
    if not_run:
        reason_code = next(iter(not_run.values()))
        raise HTTPException(status_code=409, detail={
            "code": "cannot-run", "reason_code": reason_code,
            "message": f"{app.quick_checks.describe(pair)} cannot run here: {reason_code}."})
    try:
        run = app.quick_checks.start(
            pair=pair, detector_type=request.detector_type, rtmpose_pipeline=request.rtmpose_pipeline,
            seconds_estimate=plan.get("seconds_estimate"),
            holds=app.pipeline_holds)
    except StartRefused as error:
        raise HTTPException(status_code=error.status, detail=error.detail) from None
    return QuickCheckRunState.of(run)


@quick_check_router.delete("/quick_check")
def cancel_quick_check() -> QuickCheckCancel:
    """Stop the running check; it ends within about a second, its report says `cancelled`, and the stored result of
    the EP does not change."""
    from freemocap.app.freemocap_application import get_freemocap_app
    run = get_freemocap_app().quick_checks.cancel()
    return QuickCheckCancel(run=None if run is None else QuickCheckRunState.of(run))


class PackagePlan(BaseModel):
    """One package's `certify_plan(level)`, as the start check (quick) or the full benchmark (full) runs it. A download
    item has `name`, `bytes`, and where the package gives them `source` and `sha256`."""
    package: str
    seconds_estimate: int = Field(description="A one-off upper estimate of the package's checks, in seconds.")
    total: int = Field(description="The count of checks that the run will do (report format 2.6).")
    risks: list[str] = Field(description="One fixed sentence for each thing the run can do to a device; empty at quick.")
    downloads: list[dict]
    system_changes: list[str]
    checks: list[str] = Field(description="The checks it runs: skellycam's camera check names, freemocap's check names, "
                              "skellytracker's EP check names.")


class StartCheckPlan(BaseModel):
    packages: list[PackagePlan] = Field(description="Each package's plan in its run order.")


def _raw_plans(level: str, blender_exe_path: str | None = None) -> tuple[dict, ...]:
    """Each package's plan in its run order: skellycam, freemocap, then skellytracker at quick; skellycam, skellytracker,
    then freemocap at full."""
    import skellycam
    import skellytracker
    from freemocap.certification import certify_plan, opencv_checks_requested
    if level == "quick":
        return skellycam.certify_plan(level), certify_plan(level), skellytracker.certify_plan(level)
    from freemocap.system.default_paths import get_test_media_dir
    media = get_test_media_dir()  # the full run's shared test media folder (format 2.8)
    return (skellycam.certify_plan(level, opencv_checks=opencv_checks_requested()),
            skellytracker.certify_plan(level, test_media_dir=media),
            certify_plan(level, test_media_dir=media, blender_exe_path=blender_exe_path))


def _plans(level: str = "quick", blender_exe_path: str | None = None) -> list[PackagePlan]:
    return [PackagePlan(package=plan["package"], seconds_estimate=plan["seconds_estimate"], total=plan["total"],
                        risks=plan.get("risks", []), downloads=plan["downloads"], system_changes=plan.get("system_changes", []),
                        checks=(plan.get("details") or {}).get("checks", []))
            for plan in _raw_plans(level, blender_exe_path)]


@quick_check_router.get("/start_check/plan")
def get_start_check_plan() -> StartCheckPlan:
    """What the start check runs on this machine: each package's checks, estimate, downloads and changes."""
    return StartCheckPlan(packages=_plans())


class StartCheckRequest(BaseModel):
    blender_exe_path: str | None = Field(alias="blenderExePath", default=None, description="The Blender path chosen in "
                                         "Blender settings; null uses freemocap's best guess.")


@quick_check_router.post("/start_check", status_code=202, responses={
    409: {"description": "`pipelines-running` (with `gpu_held_by`: any work, not only pipelines), `quick-check-running` "
                         "or `camera-not-responding` (with `camera_ids`)"}})
def start_start_check(request: Request, body: StartCheckRequest | None = None) -> QuickCheckRunState:
    """Start the quick check of this machine: skellycam's camera check, freemocap's own checks, then skellytracker's
    quick check of every GPU EP with no reviewed row (field-test EPs included), in a child process. Refused like a quick check; stop it with
    `DELETE /certify/quick_check`. Follow it in `app_state.certification.run` (no `items`); `start_results` says how it
    ended, and `start_required` turns false once it ended other than by a cancel."""
    from freemocap.app.freemocap_application import get_freemocap_app
    seconds = sum(plan.seconds_estimate for plan in _plans())
    client = request.client.host if request.client else None
    app = get_freemocap_app()
    _refuse_hung_cameras(app)
    try:
        run = app.quick_checks.start(pair=None, detector_type=_DEFAULTS.detector_type,
                                     seconds_estimate=seconds, holds=app.pipeline_holds,
                                     blender_exe_path=body.blender_exe_path if body else None,
                                     ui_remote=None if client is None else client not in ("127.0.0.1", "::1", "localhost"))
    except StartRefused as error:
        raise HTTPException(status_code=error.status, detail=error.detail) from None
    return QuickCheckRunState.of(run)


@quick_check_router.get("/full_benchmark/plan")
def get_full_benchmark_plan(blender_exe_path: str | None = Query(None, alias="blenderExePath", description=
                            "The Blender path chosen in Blender settings; absent uses freemocap's best guess.")) -> StartCheckPlan:
    """What the full benchmark runs on this system, for the consent step: each package's checks, estimate, downloads,
    risks and changes, in the run order. Nothing is downloaded before the start."""
    return StartCheckPlan(packages=_plans("full", blender_exe_path))


class FullBenchmarkRequest(BaseModel):
    remove_data: bool = Field(description="Remove what the run downloaded and its processing output after a successful "
                              "run; the report, bundled test images and files that were there before stay.")
    blender_exe_path: str | None = Field(alias="blenderExePath", default=None, description="The Blender path chosen in "
                                         "Blender settings; null uses freemocap's best guess.")
    downloads: list[str] = Field(default_factory=list, description="The `name` of each download that the consent step "
                                 "listed; the start is refused when the current plan needs another one.")


@quick_check_router.post("/full_benchmark", status_code=202, responses={
    409: {"description": "`downloads-changed`, `start-check-not-passed`, `pipelines-running` (with `gpu_held_by`), "
                         "`quick-check-running` or `camera-not-responding` (with `camera_ids`)"}})
def start_full_benchmark(body: FullBenchmarkRequest) -> QuickCheckRunState:
    """Start every package's level full in a child process, once the start check passed on this system. Refused like the
    start check, and every start of work is refused while it runs; stop it with `DELETE /certify/quick_check`. Follow it
    in `app_state.certification.run` (level full, with `rows`); `full_results` says how it ended, and its reports join
    the hand-in list."""
    from freemocap.app.freemocap_application import get_freemocap_app
    app = get_freemocap_app()
    plans = _raw_plans("full", body.blender_exe_path)
    # Nothing downloads without consent: the archive the consent step saw may since have been removed (format 2.6).
    unlisted = [name for plan in plans for name in (str(item.get("name") or "") for item in plan.get("downloads", ()))
                if name not in body.downloads]
    if unlisted:
        raise HTTPException(status_code=409, detail={
            "code": "downloads-changed", "message": f"The full benchmark now needs a download you did not agree to "
                                                   f"({', '.join(unlisted)}); check the downloads and start again."})
    _refuse_hung_cameras(app)
    try:
        run = app.quick_checks.start(pair=None, detector_type=_DEFAULTS.detector_type,
                                     seconds_estimate=sum(plan["seconds_estimate"] for plan in plans),
                                     holds=app.pipeline_holds, level="full", remove_data=body.remove_data,
                                     blender_exe_path=body.blender_exe_path)
    except StartRefused as error:
        raise HTTPException(status_code=error.status, detail=error.detail) from None
    return QuickCheckRunState.of(run)
