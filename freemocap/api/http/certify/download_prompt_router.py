"""The download prompt of the first start (ADR-4RXT): what it offers, and the answer that starts the ticked downloads.

`certification.download_prompt` of `app_state` says when the prompt is due. The install of the pack and the download of
the model files then ride `certification.pack_run` and `model_download` of `app_state`, as from their own rows.
"""
from fastapi import APIRouter
from pydantic import BaseModel, Field

from freemocap.api.http.onnx.model_files_router import ModelFilesPlan, get_model_files

download_prompt_router = APIRouter(prefix="/certify", tags=["Certification"])


class PackLicence(BaseModel):
    name: str
    url: str


class PromptPack(BaseModel):
    """The EP pack of the default setup."""
    execution_provider: str
    name: str
    download_bytes: int
    disk_bytes: int
    hosts: list[str] = Field(description="The hosts of the addresses of its files.")
    licences: list[PackLicence]


class DownloadPrompt(BaseModel):
    due: bool = Field(description="True when the prompt shows: no answer is recorded for this release and these GPUs.")
    pack: PromptPack | None = Field(description="Null when no pack is offered on this system.")
    models: ModelFilesPlan = Field(description="The absent model files of the default RTMPose pipeline.")


class DownloadPromptRequest(BaseModel):
    execution_provider: str | None = Field(default=None, description="The offered pack, when the user ticked it.")
    model_files: list[str] = Field(default_factory=list, description="The `name` of each ticked model file.")


class StartOutcome(BaseModel):
    code: str = Field(description="`started`, or the code of the refusal, for example `pipelines-running`.")
    message: str | None


class DownloadPromptAnswer(BaseModel):
    answer: str = Field(description="`accepted`, or `declined` when nothing was ticked.")
    pack: StartOutcome | None
    models: StartOutcome | None


def _app():
    from freemocap.app.freemocap_application import get_freemocap_app
    return get_freemocap_app()


@download_prompt_router.get("/download_prompt")
def get_download_prompt() -> DownloadPrompt:
    """The items of the prompt, read now. It uses no network."""
    from freemocap.system.certify.download_prompt import PROMPT_PIPELINE
    app = _app()
    offer = app.download_prompt.read_offer()
    pack = None if offer is None else PromptPack(
        execution_provider=offer.execution_provider, name=offer.name, download_bytes=offer.download_bytes,
        disk_bytes=offer.disk_bytes, hosts=list(offer.hosts),
        licences=[PackLicence(name=name, url=url) for name, url in offer.licences])
    return DownloadPrompt(due=app.download_prompt.due, pack=pack, models=get_model_files(PROMPT_PIPELINE))


@download_prompt_router.post("/download_prompt")
def answer_download_prompt(request: DownloadPromptRequest) -> DownloadPromptAnswer:
    """Record the answer and start each ticked download. Nothing ticked is "Not now". A refused start gives its reason;
    the EP setting and the Pipeline row still offer that download."""
    from freemocap.system.certify.download_prompt import PROMPT_PIPELINE
    app = _app()
    result = app.download_prompt.answer(
        execution_provider=request.execution_provider, model_files=request.model_files,
        start_pack=lambda key: app.ep_packs.start("install", key, app.pipeline_holds),
        start_models=lambda files: app.model_downloads.start(PROMPT_PIPELINE, files))
    return DownloadPromptAnswer(answer=result["answer"],
                                pack=None if result["pack"] is None else StartOutcome(**result["pack"]),
                                models=None if result["models"] is None else StartOutcome(**result["models"]))
