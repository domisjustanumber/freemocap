"""The quick check of one EP on one GPU (F9): its plan and its start. Its cancel is the shared
`DELETE /certify/quick_check` of `freemocap/certify_app/quick_check_router.py`.

The running check, its progress and every EP's state ride the `certification` field of `app_state`. A refusal answers
this request with the current reason (other work runs, a check runs, the EP cannot run here); nothing is queued.
"""
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from freemocap.certify_app.quick_check import StartRefused
from freemocap.certify_app.quick_check_router import QuickCheckRunState
from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
from freemocap.core.streaming.message_model import CertificationPair

ep_check_router = APIRouter(prefix="/certify", tags=["Certification"])

_DEFAULTS = CameraNodeConfig()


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
    # An old client's `rtmpose_model_name` is an unknown field, which pydantic's default `extra="ignore"` drops.


def _plan(execution_provider: str, device_key: str) -> dict:
    import skellytracker
    from skellytracker.core.errors import EpRequestError
    try:
        return skellytracker.certify_plan("quick", execution_providers=[execution_provider], device=device_key)
    except EpRequestError as error:  # an unknown or reserved EP key, or a device key that is not a GPU of this host
        raise HTTPException(status_code=400, detail={"code": "unknown-ep-or-device", "message": str(error)}) from None


@ep_check_router.get("/quick_check/plan")
def get_quick_check_plan(execution_provider: str, device_key: str) -> QuickCheckPlan:
    """What the quick check of one EP on one GPU would run, its estimate, and why a part cannot run here."""
    plan = _plan(execution_provider, device_key)
    details = plan.get("details") or {}
    return QuickCheckPlan(seconds_estimate=plan["seconds_estimate"], downloads=plan["downloads"],
                          checks=details.get("checks", []), not_run=details.get("not_run", {}))


@ep_check_router.post("/quick_check", status_code=202, responses={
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
            pair=pair, detector_type=request.detector_type, seconds_estimate=plan.get("seconds_estimate"),
            holds=app.pipeline_holds)
    except StartRefused as error:
        raise HTTPException(status_code=error.status, detail=error.detail) from None
    return QuickCheckRunState.of(run)
