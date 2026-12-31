"""One launch of a plugin as a background job: its progress, its screens that wait for the user, and the import of its result.

The status that a client reads is complete, so a window can close and open again during a launch. One launch runs at a time.
"""
import base64
import logging
import os
import shutil
import sys
import tempfile
import threading
import time
from collections.abc import Callable
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path
from typing import Any, Literal

import freemocap
from freemocap.core.plugins.plugin_folder import (
    PluginError,
    allow,
    data_folder,
    find_plugin,
    python_of,
)
from freemocap.core.tracking.tracking_folders import tracking_downloads_folder
from freemocap.system.default_paths import (
    LOG_FILE_FOLDER_NAME,
    LOGS_INFO_AND_SETTINGS_FOLDER_NAME,
    get_default_freemocap_base_folder_path,
)

logger = logging.getLogger(__name__)

SHUTDOWN_GRACE_SECONDS = 5.0
WORK_FOLDER = "plugin_work-"
OLD_WORK_SECONDS = 7 * 24 * 3600


@dataclass(frozen=True)
class PluginScreen:
    number: int
    """An answer names it, so a late answer never reaches the next screen."""
    form: dict[str, Any]
    """A flat JSON Schema (`specs/plugins/screens.md`)."""
    values: dict[str, Any]
    errors: dict[str, str]


@dataclass(frozen=True)
class PluginLaunch:
    name: str
    title: str
    state: Literal[
        "running", "cancelling", "imported", "nothing", "cancelled", "failed"
    ]
    fraction: float | None
    text: str
    notices: tuple[str, ...]
    pictures: tuple[str, ...]
    """The titles. The place in the list is the number of the picture."""
    address: str | None
    """The last page that the plugin wants to show in the browser of the user."""
    screen: PluginScreen | None
    """It waits for an answer."""
    keys: tuple[str, ...]
    """The new pipelines and models."""
    message: str
    """Why it failed."""
    log: str
    """The file with what the plugin wrote."""


class _Cancelled(Exception):
    pass


@dataclass
class PluginLaunches:
    launch: PluginLaunch | None = None
    """The running launch, or how the last one ended."""
    _pictures: list[tuple[str, bytes]] = field(default_factory=list)
    _changed: threading.Condition = field(default_factory=threading.Condition)
    _answer: dict[str, Any] | None = None
    _screens: int = 0
    _cancel: threading.Event = field(default_factory=threading.Event)
    _thread: threading.Thread | None = None

    @property
    def running(self) -> str | None:
        """The name of the plugin that runs now."""
        launch = self.launch
        return (
            launch.name
            if launch is not None and launch.state in ("running", "cancelling")
            else None
        )

    def start(
        self,
        name: str,
        *,
        allowed: bool,
        read_pipelines: Callable[[], None],
        is_tracking: Callable[[], bool],
    ) -> PluginLaunch:
        plugin = find_plugin(name)
        folder = Path(plugin.folder)
        python = python_of(folder)
        if plugin.problem or python is None:
            raise PluginError(plugin.problem or f"Install {plugin.title} first.")
        if plugin.ask_first and not allowed:
            raise PluginError(
                f"FreeMoCap did not download {plugin.title}. Allow it first."
            )
        with self._changed:
            if self.running is not None:
                raise PluginError(
                    "Another plugin is running. Start this one when it ends."
                )
            if plugin.ask_first:
                allow(name)
            self._cancel, self._answer, self._pictures = threading.Event(), None, []
            log = Path(
                get_default_freemocap_base_folder_path(),
                LOGS_INFO_AND_SETTINGS_FOLDER_NAME,
                LOG_FILE_FOLDER_NAME,
                f"plugin_{name}.log",
            )
            self.launch = PluginLaunch(
                name=name,
                title=plugin.title,
                state="running",
                fraction=None,
                text="",
                notices=(),
                pictures=(),
                address=None,
                screen=None,
                keys=(),
                message="",
                log=str(log),
            )
            self._thread = threading.Thread(
                target=self._run,
                args=(
                    folder,
                    python,
                    log,
                    _Answers(self, name, self._cancel, read_pipelines, is_tracking),
                ),
                name=f"Plugin {name}",
                daemon=True,
            )
            self._thread.start()
            return self.launch

    def _run(self, folder: Path, python: Path, log: Path, answers: "_Answers") -> None:
        from freemocap_plugin_kit.description import read_description
        from freemocap_plugin_kit.running import Outcome, run_plugin
        from skellytracker.core.library import CancelledError

        name = answers.name
        logger.info("Plugin %s started", name)
        try:
            log.parent.mkdir(parents=True, exist_ok=True)
            lend_cpp_runtime(python)
            with _work_folder() as work, log.open("wb") as errors:
                outcome = run_plugin(
                    [str(python), "-m", read_description(folder).module],
                    name=name,
                    folder=folder,
                    work_folder=Path(work),
                    data_folder=data_folder(name),
                    answers=answers,
                    log=errors,
                    freemocap_version=freemocap.__version__.removeprefix("v"),
                    cancel=self._cancel,
                )
        except (_Cancelled, CancelledError):
            outcome = Outcome("cancelled")
        except Exception as error:  # noqa: BLE001 - the user sees how the launch ended
            logger.exception("Plugin %s failed", name)
            outcome = Outcome("failed", message=str(error) or type(error).__name__)
        self.update(
            state=outcome.kind,
            keys=outcome.keys,
            message=outcome.message,
            screen=None,
            address=None,
        )
        logger.info("Plugin %s ended: %s", name, outcome.kind)

    def update(self, **changes: Any) -> None:
        with self._changed:
            assert self.launch is not None
            self.launch = replace(self.launch, **changes)

    def answer(self, number: int, answers: dict[str, Any]) -> None:
        with self._changed:
            if (
                self.launch is None
                or self.launch.screen is None
                or self.launch.screen.number != number
            ):
                raise PluginError("The plugin does not wait for this answer any more.")
            self._answer = answers
            self.launch = replace(self.launch, screen=None)
            self._changed.notify_all()

    def wait_for_answer(
        self,
        form: dict[str, Any],
        values: dict[str, Any],
        errors: dict[str, str],
        cancel: threading.Event,
    ) -> dict[str, Any]:
        with self._changed:
            assert self.launch is not None
            self._screens += 1
            self.launch = replace(
                self.launch, screen=PluginScreen(self._screens, form, values, errors)
            )
            while self._answer is None:
                if cancel.is_set():
                    raise _Cancelled
                self._changed.wait(0.2)
            given, self._answer = self._answer, None
            return given

    def add_picture(self, title: str, kind: str, data: bytes) -> None:
        with self._changed:
            assert self.launch is not None
            self._pictures.append((kind, data))
            self.launch = replace(self.launch, pictures=(*self.launch.pictures, title))

    def picture(self, number: int) -> str:
        """A picture as a `data:` address."""
        try:
            kind, data = self._pictures[number]
        except IndexError:
            raise PluginError("This picture is not there any more.") from None
        return f"data:image/{kind};base64,{base64.b64encode(data).decode()}"

    def cancel(self) -> PluginLaunch | None:
        with self._changed:
            if self.launch is not None and self.launch.state == "running":
                self._cancel.set()
                self.launch = replace(self.launch, state="cancelling", screen=None)
            return self.launch

    def close(self) -> None:
        self._cancel.set()
        if self._thread is not None:
            self._thread.join(timeout=SHUTDOWN_GRACE_SECONDS)


def lend_cpp_runtime(python: Path) -> None:
    """Copy the C++ runtime of the installed FreeMoCap beside the base Python of a plugin, when this Windows has none.

    PyTorch and ONNX Runtime need `msvcp140.dll`, which only an installer of Visual C++ brings, and `run_plugin` hides the DLL folder of FreeMoCap.
    A copy there goes before the one of Windows, which can be newer, so a file that Windows has is not copied.
    A FreeMoCap from source needs the same files itself.
    """
    if os.name != "nt" or not getattr(sys, "frozen", False):
        return
    settings = (python.parent.parent / "pyvenv.cfg").read_text(encoding="utf-8")
    base = next(
        Path(line.partition("=")[2].strip())
        for line in settings.splitlines()
        if line.partition("=")[0].strip() == "home"
    )
    windows = Path(os.environ["SYSTEMROOT"]) / "System32"
    for library in Path(sys._MEIPASS).glob("msvcp140*.dll"):
        if (
            not (windows / library.name).is_file()
            and not (base / library.name).is_file()
        ):
            shutil.copyfile(library, base / library.name)


def _work_folder() -> tempfile.TemporaryDirectory:
    """On the disk of the downloads, because a model can be larger than the free space for temporary files."""
    from skellytracker.core.library import delete_folder

    parent = tracking_downloads_folder()
    for left in parent.glob(
        f"{WORK_FOLDER}*"
    ):  # a crash left it; the age protects the launch of another server
        if time.time() - left.stat().st_mtime > OLD_WORK_SECONDS:
            delete_folder(left)
    return tempfile.TemporaryDirectory(
        dir=parent, prefix=WORK_FOLDER, ignore_cleanup_errors=True
    )


@dataclass
class _Answers:
    """What FreeMoCap does for each message of a plugin (`freemocap_plugin_kit.running.Answers`)."""

    launches: PluginLaunches
    name: str
    cancel: threading.Event
    read_pipelines: Callable[[], None]
    is_tracking: Callable[[], bool]
    replaced: list[str] = field(default_factory=list)

    def ask(
        self, schema: dict[str, Any], values: dict[str, Any], errors: dict[str, str]
    ) -> dict[str, Any]:
        return self.launches.wait_for_answer(schema, values, errors, self.cancel)

    def progress(self, fraction: float | None, text: str) -> None:
        self.launches.update(fraction=fraction, text=text)

    def notice(self, text: str) -> None:
        assert self.launches.launch is not None
        self.launches.update(notices=(*self.launches.launch.notices, text))

    def picture(self, path: Path, title: str) -> None:
        self.launches.add_picture(
            title, "png" if path.suffix.lower() == ".png" else "jpeg", path.read_bytes()
        )

    def open_address(self, address: str) -> None:
        self.launches.update(address=address)

    def models(self) -> list[dict[str, Any]]:
        from skellytracker.core.detectors import list_detectors
        from skellytracker.core.pipelines import list_pipeline_models

        roles = {
            entry.key: list(entry.role)
            for entry in list_detectors()
            if not entry.superseded
        }
        return [
            {
                "key": model.key,
                "name": model.name,
                "roles": roles[model.key.partition("==")[0]],
                "sizes": list(model.sizes),
            }
            for model in list_pipeline_models()
        ]

    def pipelines(self) -> list[dict[str, Any]]:
        from skellytracker.core.pipelines import list_pipeline_offers

        return [
            {"key": offer.key, "name": offer.name, "description": offer.description}
            for offer in list_pipeline_offers()
            if offer.problem is None
        ]

    def pipeline(self, key: str) -> dict[str, Any] | None:
        from skellytracker.core.pipelines import load_offered_pipeline

        try:
            return load_offered_pipeline(key).model_dump(
                mode="json", exclude_unset=True
            )
        except (KeyError, ValueError, RuntimeError, OSError) as error:
            logger.info(
                "The plugin %s asked for the pipeline %s: %s", self.name, key, error
            )
            return None

    def pipeline_format(self) -> dict[str, Any]:
        from skellytracker.core.pipelines import pipeline_format

        return asdict(pipeline_format())

    def pipeline_problems(self, pipeline: dict[str, Any]) -> list[str]:
        from skellytracker.core.pipelines import pipeline_problems

        return [str(problem) for problem in pipeline_problems(pipeline)]

    def claim_name(self, model_id: str) -> bool:
        from skellytracker.core.library import replace_question

        question = replace_question(self.name, model_id)
        if question is None or model_id in self.replaced:
            return True
        form = {
            "type": "object",
            "title": "Replace the old import?",
            "description": question,
            "properties": {
                "replace": {"type": "boolean", "title": "Replace it", "default": False}
            },
        }
        free = self.ask(form, {}, {}).get("replace") is True
        if free:
            self.replaced.append(model_id)
        return free

    def store(
        self, work_folder: Path, files: dict[str, list[str]]
    ) -> tuple[list[str], list[str]]:
        from skellytracker.core.library import LibraryError, import_files

        # Windows does not replace a file that a run has open, and a run that starts again needs its files.
        while self.replaced and self.is_tracking():
            self.progress(None, "Stop tracking to finish the import")
            if self.cancel.wait(0.5):
                raise _Cancelled
        self.progress(None, "Checking the files")
        try:
            stored = import_files(
                work_folder,
                self.name,
                replace=self.replaced,
                cancel=self.cancel,
                **files,
            )
        except LibraryError as error:
            return [], list(getattr(error, "problems", (str(error),)))
        self.read_pipelines()
        return [*stored.pipelines, *stored.models], []
