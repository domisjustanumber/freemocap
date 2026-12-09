"""The model files of the RTMPose pipeline choice (ADR-4YW3): the plan, the start of a download of the ticked files and
its cancel. The running download and how it ended ride `model_download` of `app_state`; nothing is queued."""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from freemocap.core.streaming.message_model import ModelDownloadRun
from freemocap.core.tracking.pipeline_runs import RtmposePipeline

model_files_router = APIRouter(prefix="/onnx", tags=["ONNX"])


class ModelFile(BaseModel):
    """One absent file of the plan. The start request sends `name` back as the consent to download it."""
    name: str
    filename: str
    model: str
    size: str
    precision: str
    bytes: int | None
    licence: str | None = Field(description="The licence id of the model, as its sidecar gives it.")


class ModelFilesPlan(BaseModel):
    rtmpose_pipeline: RtmposePipeline
    files: list[ModelFile]
    total_bytes: int | None = Field(description="Null when the size of a file is not known.")
    hosts: list[str]
    no_address: list[str] = Field(description="Each absent file with no download address, as `<model key>:<filename>`.")
    complete: bool = Field(description="True when no file of the pipeline is absent.")


class ModelDownloadRequest(BaseModel):
    rtmpose_pipeline: RtmposePipeline
    files: list[str] = Field(description="The `name` of each file of the plan that the user ticked.")


class ModelDownloadCancel(BaseModel):
    run: ModelDownloadRun | None = Field(description="The download that was asked to stop; null when none ran.")


def _manager():
    from freemocap.app.freemocap_application import get_freemocap_app
    return get_freemocap_app().model_downloads


@model_files_router.get("/model_files")
def get_model_files(rtmpose_pipeline: RtmposePipeline) -> ModelFilesPlan:
    """The absent model files of the pipeline choice, from skellytracker's plan. It uses no network."""
    from freemocap.core.tracking.model_download import file_name, read_plan
    plan = read_plan(rtmpose_pipeline)
    licences = dict(plan.licenses)
    return ModelFilesPlan(
        rtmpose_pipeline=rtmpose_pipeline,
        files=[ModelFile(name=file_name(item.key, item.filename), filename=item.filename, model=item.key, size=item.size,
                         precision=item.precision, bytes=item.bytes, licence=licences.get(item.key)) for item in plan.items],
        total_bytes=plan.total_bytes, hosts=list(plan.hosts), no_address=list(plan.no_address),
        complete=not plan.items and not plan.no_address)


@model_files_router.post("/model_files/download", status_code=202, responses={
    409: {"description": "`download-running`, or `download-not-in-plan` (a ticked name is not a file of this pipeline)"},
    422: {"description": "`download-no-files`, or a request that does not validate"}})
def start_model_download(request: ModelDownloadRequest) -> ModelDownloadRun:
    """Download the ticked files of the server's own fresh plan. A ticked file that is on this system now is skipped.

    One download at a time; a running pipeline does not refuse it. Follow it in `app_state.model_download`; cancel it
    with `DELETE /onnx/model_files/download`."""
    from freemocap.core.tracking.model_download import DownloadRefused
    try:
        return _manager().start(request.rtmpose_pipeline, request.files)
    except DownloadRefused as error:
        raise HTTPException(status_code=error.status, detail=error.detail) from None


@model_files_router.delete("/model_files/download")
def cancel_model_download() -> ModelDownloadCancel:
    """Ask the running download to stop; `app_state.model_download` shows `cancelling`, then how it ended."""
    return ModelDownloadCancel(run=_manager().cancel())
