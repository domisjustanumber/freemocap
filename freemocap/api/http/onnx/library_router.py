"""The "Tracking downloads" window: what is on this computer, what it can download, and what each license permits.

SkellyTracker owns the list, the rules of a removal and the texts of its errors (decision 7Q4M). The downloads themselves
start in `pipeline_setup_router.py`.
"""
from collections.abc import Callable
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from skellytracker.core.library import Library, RemovalResult

from freemocap.api.http.onnx.pipeline_setup_router import (
    DownloadState,
    _downloads,
    _state,
    is_tracking,
)

library_router = APIRouter(prefix="/onnx/library", tags=["ONNX"])


class TrackingLibrary(BaseModel):
    library: Library
    folder: str = Field(
        description="The downloads folder on the computer of the server."
    )
    download: DownloadState | None


class RemovalRequest(BaseModel):
    """What to remove: one pipeline with the models that no other pipeline uses, single model files, one execution provider,
    or the DeepLabCut converter."""

    pipeline: str | None = None
    files: list[str] | None = Field(
        default=None, description="The ids of the files in the list."
    )
    execution_provider: str | None = None
    deeplabcut_converter: Literal[True] | None = None


class SourceRequest(BaseModel):
    address: str = Field(description="The address of a Hugging Face repository.")
    experimental: bool = False


class SourceChange(BaseModel):
    experimental: bool | None = None
    enabled: bool | None = None


class OnlineChoice(BaseModel):
    enabled: bool


class SourcesCheck(BaseModel):
    error: str | None = Field(
        description="Why an online repository did not answer. The others are up to date."
    )


def _change(change: Callable[[], Any], *, removes: bool = False) -> Any:
    from skellytracker.core.detectors import ModelSourceError
    from skellytracker.core.errors import EpRequestError
    from skellytracker.core.library import LibraryError

    from freemocap.app.freemocap_application import get_freemocap_app
    from freemocap.core.tracking.tracking_downloads import DownloadRefusedError

    # Windows does not delete a file that a run has open, and a run that starts again needs its files.
    if removes and is_tracking(get_freemocap_app()):
        raise HTTPException(
            status_code=409, detail="Stop tracking first, then remove it."
        )
    try:
        return _downloads().change(change)
    except (
        DownloadRefusedError,
        LibraryError,
        ModelSourceError,
        EpRequestError,
    ) as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@library_router.get("", operation_id="get_tracking_library")
def get_tracking_library() -> TrackingLibrary:
    """Each pipeline, model file and execution provider, with its size, its source and its licenses. It uses no network."""
    from skellytracker.core.library import read_library

    from freemocap.core.tracking.tracking_folders import tracking_downloads_folder

    return TrackingLibrary(
        library=read_library(),
        folder=str(tracking_downloads_folder()),
        download=_state(_downloads().job),
    )


@library_router.post("/remove", operation_id="remove_tracking_download")
def remove_tracking_download(request: RemovalRequest) -> RemovalResult:
    from skellytracker.core.library import (
        remove_converter,
        remove_files,
        remove_pipeline,
        remove_provider,
    )

    chosen = [
        value
        for value in (
            request.pipeline,
            request.files,
            request.execution_provider,
            request.deeplabcut_converter,
        )
        if value is not None
    ]
    if len(chosen) != 1:
        raise HTTPException(
            status_code=422,
            detail="Give one of `pipeline`, `files`, `execution_provider` and `deeplabcut_converter`.",
        )
    if request.pipeline is not None:
        return _change(lambda: remove_pipeline(request.pipeline), removes=True)
    if request.files is not None:
        return _change(lambda: remove_files(request.files), removes=True)
    if request.deeplabcut_converter:
        return _change(remove_converter, removes=True)
    return _change(lambda: remove_provider(request.execution_provider), removes=True)


@library_router.post("/remove_all", operation_id="remove_all_tracking_downloads")
def remove_all_tracking_downloads() -> RemovalResult:
    """Delete each download. The files of the user and the files of the installer stay."""
    from skellytracker.core.library import delete_all_downloads

    return _change(delete_all_downloads, removes=True)


@library_router.post("/check", operation_id="check_tracking_sources")
def check_tracking_sources() -> SourcesCheck:
    """Ask the online repositories for new pipelines and models. It downloads only their small description files."""
    return SourcesCheck(error=_downloads().refresh(force=True))


@library_router.put(
    "/online", status_code=204, operation_id="set_tracking_sources_online"
)
def set_tracking_sources_online(choice: OnlineChoice) -> None:
    """Permit or stop the check of each online repository, also of those that come with FreeMoCap."""
    from skellytracker.core.detectors import set_online

    _change(lambda: set_online(choice.enabled))


@library_router.post("/sources", status_code=204, operation_id="add_tracking_source")
def add_tracking_source(request: SourceRequest) -> None:
    from skellytracker.core.detectors import add_model_repository

    _change(
        lambda: add_model_repository(request.address, experimental=request.experimental)
    )


@library_router.patch(
    "/sources/{name}", status_code=204, operation_id="change_tracking_source"
)
def change_tracking_source(name: str, change: SourceChange) -> None:
    from skellytracker.core.detectors import update_model_source

    _change(
        lambda: update_model_source(
            name, experimental=change.experimental, enabled=change.enabled
        )
    )


@library_router.delete(
    "/sources/{name}", status_code=204, operation_id="remove_tracking_source"
)
def remove_tracking_source(name: str) -> None:
    """Forget an online repository of the user. The model files that came from it stay until the user removes them."""
    from skellytracker.core.detectors import remove_model_source

    _change(lambda: remove_model_source(name))
