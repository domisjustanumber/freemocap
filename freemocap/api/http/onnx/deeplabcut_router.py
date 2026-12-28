"""The import of a DeepLabCut project of the user, as a model and a pipeline on this computer (decision 9WQ2).

SkellyTracker owns the converter and the import. Both jobs report their progress as a download does, in `GET /onnx/pipelines/download`.
"""
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from skellytracker.core.library import DeepLabCutProject

from freemocap.api.http.onnx.pipeline_setup_router import (
    DownloadState,
    _downloads,
    _state,
    is_tracking,
)

deeplabcut_router = APIRouter(prefix="/onnx/deeplabcut", tags=["ONNX"])


class ProjectFolder(BaseModel):
    folder: str = Field(
        description="The project folder on the computer of the server: the one with `config.yaml`."
    )


class ProjectImport(ProjectFolder):
    name: str = Field(description="The name of the new pipeline and its model.")
    run: str | None = Field(
        default=None,
        description="One of the training runs of the project. Null is the run that the project gives.",
    )
    size: tuple[int, int] | None = Field(
        default=None,
        description="Width and height of the camera picture. Null is the size that the project gives.",
    )
    replace: bool = Field(
        default=False, description="Replace an import with this name."
    )


@deeplabcut_router.post("/project", operation_id="inspect_deeplabcut_project")
def inspect_deeplabcut_project(request: ProjectFolder) -> DeepLabCutProject:
    """What the project holds, and what the user must still select. It needs the converter."""
    from skellytracker.core.library import LibraryError, inspect_project

    try:
        return inspect_project(request.folder)
    except (
        LibraryError,
        RuntimeError,
    ) as error:  # RuntimeError: the converter itself failed
        raise HTTPException(status_code=409, detail=str(error)) from error


@deeplabcut_router.post(
    "/converter", status_code=202, operation_id="install_deeplabcut_converter"
)
def install_deeplabcut_converter() -> DownloadState:
    from freemocap.core.tracking.tracking_downloads import DownloadRefusedError

    try:
        return _state(_downloads().install_deeplabcut_converter())
    except DownloadRefusedError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


@deeplabcut_router.post(
    "/import", status_code=202, operation_id="import_deeplabcut_project"
)
def import_deeplabcut_project(request: ProjectImport) -> DownloadState:
    """Start the import. The status 412 means that `replace` is necessary: the text says what the import replaces."""
    from skellytracker.core.library import ProjectExistsError

    from freemocap.app.freemocap_application import get_freemocap_app
    from freemocap.core.tracking.tracking_downloads import DownloadRefusedError

    # Windows does not replace a file that a run has open.
    if request.replace and is_tracking(get_freemocap_app()):
        raise HTTPException(
            status_code=409, detail="Stop tracking first, then import it again."
        )
    try:
        return _state(
            _downloads().import_deeplabcut_project(
                request.folder, request.name, request.run, request.size, request.replace
            )
        )
    except ProjectExistsError as error:
        raise HTTPException(status_code=412, detail=str(error)) from error
    except DownloadRefusedError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
