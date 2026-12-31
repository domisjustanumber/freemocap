"""The Plugins tab: which plugins there are, their install and removal, and the launch of one (`specs/plugins/`)."""
from collections.abc import Callable
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from freemocap.api.http.onnx.library_router import SourceChange
from freemocap.api.http.onnx.pipeline_setup_router import (
    DownloadState,
    _state,
    is_tracking,
)
from freemocap.core.plugins.plugin_folder import (
    Plugin,
    PluginError,
    find_plugin,
    plugins_folder,
    read_plugins,
    remove,
)
from freemocap.core.plugins.plugin_launch import PluginLaunch
from freemocap.core.plugins.plugin_sources import (
    PluginSource,
    add_plugin_source,
    list_plugin_sources,
    remove_plugin_source,
    skipped_plugin_sources,
    update_plugin_source,
)

plugins_router = APIRouter(prefix="/plugins", tags=["Plugins"])


class PluginList(BaseModel):
    plugins: list[Plugin]
    folder: str = Field(description="The user can copy a plugin here.")
    sources: list[PluginSource] = Field(description="Those that the user added.")
    skipped_sources: list[str] = Field(
        description="Sources of the user with a name that FreeMoCap now uses itself."
    )
    launch: PluginLaunch | None = Field(
        description="The running launch, or how the last one ended."
    )
    download: DownloadState | None = Field(
        description="The running install or other download, or how the last one ended."
    )


class PluginSourceRequest(BaseModel):
    address: str = Field(
        description="The https address of a list of plugins, or a folder with the list plugins.json."
    )
    experimental: bool = False


class PluginName(BaseModel):
    name: str


class PluginRemoval(PluginName):
    with_data: bool = Field(
        default=False,
        description="Also delete what the plugin remembers, for example a sign-in.",
    )


class PluginStart(PluginName):
    allowed: bool = Field(
        default=False,
        description="The user allowed a plugin that is not from FreeMoCap.",
    )


class PluginAnswer(BaseModel):
    screen: int = Field(description="The number of the screen.")
    answers: dict[str, Any]


class PluginPicture(BaseModel):
    address: str = Field(description="The picture as a `data:` address.")


def _app():
    from freemocap.app.freemocap_application import get_freemocap_app

    return get_freemocap_app()


def _refusing(action: Callable[[], Any]) -> Any:
    from freemocap.core.tracking.tracking_downloads import DownloadRefusedError

    try:
        return action()
    except (PluginError, DownloadRefusedError) as error:
        raise HTTPException(status_code=409, detail=str(error)) from error


def _not_running(name: str) -> None:
    if _app().plugin_launches.running == name:
        raise PluginError(
            f"{find_plugin(name).title} is running. Try again when it ends."
        )


@plugins_router.get("", operation_id="get_plugins")
def get_plugins() -> PluginList:
    """Each plugin on this computer and in the last list of each source. It uses no network."""
    plugins_folder().mkdir(parents=True, exist_ok=True)
    return PluginList(
        plugins=read_plugins(),
        folder=str(plugins_folder()),
        sources=[source for source in list_plugin_sources() if not source.official],
        skipped_sources=skipped_plugin_sources(),
        launch=_app().plugin_launches.launch,
        download=_state(_app().tracking_downloads.job),
    )


@plugins_router.post("/sources", operation_id="add_plugin_source", status_code=204)
def add_source(request: PluginSourceRequest) -> None:
    """Add a source of plugins. `check_tracking_sources` then gets its list."""
    _refusing(
        lambda: add_plugin_source(request.address, experimental=request.experimental)
    )


@plugins_router.patch(
    "/sources/{name}", operation_id="change_plugin_source", status_code=204
)
def change_source(name: str, change: SourceChange) -> None:
    _refusing(
        lambda: update_plugin_source(
            name, experimental=change.experimental, enabled=change.enabled
        )
    )


@plugins_router.delete(
    "/sources/{name}", operation_id="remove_plugin_source", status_code=204
)
def remove_source(name: str) -> None:
    """Forget a source of the user. The plugins that came from it stay until the user removes them."""
    _refusing(lambda: remove_plugin_source(name))


@plugins_router.post("/install", operation_id="install_plugin", status_code=202)
def install_plugin(request: PluginName) -> DownloadState:
    """Install or update a plugin, or make the Python environment of a plugin that the user copied."""

    def start():
        _not_running(request.name)
        return _app().tracking_downloads.install_plugin(request.name)

    return _state(_refusing(start))


@plugins_router.post("/remove", operation_id="remove_plugin", status_code=204)
def remove_plugin(request: PluginRemoval) -> None:
    """Delete a plugin. The models that it brought in stay."""

    def change():
        _not_running(request.name)
        remove(request.name, with_data=request.with_data)

    _refusing(lambda: _app().tracking_downloads.change(change))


@plugins_router.post("/launch", operation_id="launch_plugin", status_code=202)
def launch_plugin(request: PluginStart) -> PluginLaunch:
    app = _app()

    def start():
        job = app.tracking_downloads.job
        if (
            job is not None
            and job.state in ("running", "cancelling")
            and (job.kind, job.name) == ("plugin", request.name)
        ):
            raise PluginError("The install is running. Launch the plugin when it ends.")
        return app.plugin_launches.start(
            request.name,
            allowed=request.allowed,
            read_pipelines=app.tracking_downloads.read_pipelines,
            is_tracking=lambda: is_tracking(app),
        )

    return _refusing(start)


@plugins_router.post("/launch/answer", operation_id="answer_plugin", status_code=204)
def answer_plugin(request: PluginAnswer) -> None:
    """Answer the screen that waits. The plugin shows it again, with the reasons, when an answer does not fit."""
    _refusing(lambda: _app().plugin_launches.answer(request.screen, request.answers))


@plugins_router.post("/launch/cancel", operation_id="cancel_plugin")
def cancel_plugin() -> PluginLaunch | None:
    return _app().plugin_launches.cancel()


@plugins_router.get("/launch/pictures/{number}", operation_id="get_plugin_picture")
def get_plugin_picture(number: int) -> PluginPicture:
    return PluginPicture(
        address=_refusing(lambda: _app().plugin_launches.picture(number))
    )
