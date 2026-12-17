"""Install of an EP pack (a wheel pack or a Windows ML EP) and remove of a Windows ML EP: start one, and cancel a
running install.

The running job and how it ended ride `certification.pack_run` and `certification.last_pack_result` of `app_state`;
the EP's new state comes from skellytracker's status, read again when the job ends. A refusal answers this request
with the current reason; nothing is queued. The routes work also while certify is off.
"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from freemocap.core.streaming.message_model import EpPackRun

ep_pack_router = APIRouter(prefix="/certify", tags=["Certification"])


class EpPackRequest(BaseModel):
    execution_provider: str = Field(description="skellytracker's key of an EP of this host.")


class EpPackInstallRequest(EpPackRequest):
    field_test: bool = Field(False, description="The person chose this experimental EP (field test) after its warning: "
                                                "record skellytracker's opt-in, then install.")


class EpPackRunState(BaseModel):
    """The running install or remove, as `certification.pack_run` of `app_state` carries it."""
    action: str
    execution_provider: str
    phase: str | None
    fraction: float | None

    @classmethod
    def of(cls, run: EpPackRun) -> "EpPackRunState":
        return cls(action=run.action, execution_provider=run.execution_provider, phase=run.phase, fraction=run.fraction)


class EpPackCancel(BaseModel):
    run: EpPackRunState | None = Field(description="The job that was asked to stop; null when none was running.")


def _refused(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _start(action: str, key: str) -> EpPackRunState:
    from freemocap.app.freemocap_application import get_freemocap_app
    app = get_freemocap_app()
    return EpPackRunState.of(app.ep_packs.start(action, key, app.pipeline_holds))


def _windows_ml_row(key: str):
    from freemocap.system.certify.ep_packs import windows_ml_row
    row = windows_ml_row(key)
    if row is None:
        raise _refused(400, "not-windows-ml", f"{key} is not an EP of the Windows ML catalog on this system.")
    return row


@ep_pack_router.post("/ep_pack/install", status_code=202, responses={
    400: {"description": "`no-pack` (the EP needs no download on this system, or skellytracker does not list it)"},
    409: {"description": "`cannot-install` (the EP is installed, or skellytracker refuses it, for example a field-test "
                         "EP with no `field_test`), or `ep-pack-running`"}})
def install_ep_pack(request: EpPackInstallRequest) -> EpPackRunState:
    """Install the pack of one EP that is not installed: a wheel pack of skellytracker's EP store, or the Windows ML
    package of the EP (Windows may download it). With `field_test`, first record the person's opt-in to the EP.

    It takes no claim: cameras, recording and processing go on while it runs, and the new EP is usable at the next
    start of processing. Refused only while another install or remove runs. Follow it in
    `app_state.certification.pack_run`; cancel it with `DELETE /certify/ep_pack`."""
    from skellytracker.core import eps
    from skellytracker.core.errors import EpRequestError, EpUnavailableError
    from freemocap.system.certify.ep_packs import provider_row
    key = request.execution_provider
    row = provider_row(key)
    if row is None or row.state == "unsupported" or row.installed is None:
        raise _refused(400, "no-pack", f"{row.label if row else key} has no pack to download on this system.")
    # Only a missing package: an install over a present Windows ML package would record it as `was_present`, and
    # Remove would then never take away what this app added.
    if row.installed:
        raise _refused(409, "cannot-install", f"{row.label} is installed here; install only adds a missing pack.")
    try:
        eps.plan_install([key], field_test=request.field_test)  # the same refusals the install would give
    except (EpRequestError, EpUnavailableError) as error:
        raise _refused(409, "cannot-install", str(error)) from None
    if request.field_test:
        eps.opt_in_field_test(key)
    return _start("install", key)


@ep_pack_router.post("/ep_pack/remove", status_code=202, responses={
    400: {"description": "`not-windows-ml`"},
    409: {"description": "`pipelines-running` (with `gpu_held_by`: any work), `quick-check-running`, or `ep-pack-running`"}})
def remove_ep_pack(request: EpPackRequest) -> EpPackRunState:
    """Remove the Windows ML package of one EP that this app installed; a package that was on the machine before stays.

    Refused while any work runs, a quick check runs, or another install or remove runs (a running session holds the
    package); while it runs every other start is refused. How it ended shows in
    `app_state.certification.last_pack_result`."""
    _windows_ml_row(request.execution_provider)
    return _start("remove", request.execution_provider)


@ep_pack_router.delete("/ep_pack")
def cancel_ep_pack() -> EpPackCancel:
    """Ask a running install to stop; Windows ML stops it when it can, and a remove runs to its end."""
    from freemocap.app.freemocap_application import get_freemocap_app
    run = get_freemocap_app().ep_packs.cancel()
    return EpPackCancel(run=None if run is None else EpPackRunState.of(run))
