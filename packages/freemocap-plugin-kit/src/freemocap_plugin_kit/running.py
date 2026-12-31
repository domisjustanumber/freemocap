"""The side of FreeMoCap: start a plugin and answer its messages. Python 3.11 or newer.

The window of FreeMoCap and the test host are two `Answers` for the same `run_plugin`.
"""
from __future__ import annotations

import contextlib
import json
import os
import signal
import subprocess
import sys
import threading
from dataclasses import dataclass, field
from typing import IO, Any, Protocol, TYPE_CHECKING
from urllib.parse import urlsplit

from freemocap_plugin_kit import INTERFACE, screens
from freemocap_plugin_kit.results import result_problems

if TYPE_CHECKING:
    from collections.abc import Iterator
    from pathlib import Path

CANCEL_SECONDS = 10
"""The time that a plugin has to clean up after a cancel, for example to stop a container."""
MAX_LINE = 16 * 1024 * 1024


class Answers(Protocol):
    """What FreeMoCap does for each message. `ask` and `claim_name` wait for the user."""

    def ask(
        self, schema: dict[str, Any], values: dict[str, Any], errors: dict[str, str]
    ) -> dict[str, Any]:
        ...

    def progress(self, fraction: float | None, text: str) -> None:
        ...

    def notice(self, text: str) -> None:
        ...

    def picture(self, path: Path, title: str) -> None:
        ...

    def open_address(self, address: str) -> None:
        ...

    def models(self) -> list[dict[str, Any]]:
        ...

    def pipelines(self) -> list[dict[str, Any]]:
        ...

    def pipeline(self, key: str) -> dict[str, Any] | None:
        """The content of an installed pipeline, or None when there is none with this key."""

    def pipeline_format(self) -> dict[str, Any]:
        ...

    def pipeline_problems(self, pipeline: dict[str, Any]) -> list[str]:
        ...

    def claim_name(self, model_id: str) -> bool:
        ...

    def store(
        self, work_folder: Path, files: dict[str, list[str]]
    ) -> tuple[list[str], list[str]]:
        """Check and store the files. Return the keys, and the problems. With a problem, store nothing."""


@dataclass(frozen=True)
class Outcome:
    """How a launch ended. `message` is for the user when `kind` is `failed`."""

    kind: str
    """`imported`, `nothing` (the user left with no import), `cancelled` or `failed`."""
    keys: tuple[str, ...] = ()
    message: str = ""


class _BadMessage(Exception):
    """The plugin broke the protocol. The launch ends."""


@dataclass
class _Refusal(Exception):
    message: str
    problems: list[str] = field(default_factory=list)


def run_plugin(
    command: list[str],
    *,
    name: str,
    folder: Path,
    work_folder: Path,
    data_folder: Path,
    answers: Answers,
    log: IO[bytes],
    freemocap_version: str,
    cancel: threading.Event | None = None,
) -> Outcome:
    """Run one launch of a plugin until it ends. `command` is the Python of the plugin with `-m` and its module."""
    work_folder.mkdir(parents=True, exist_ok=True)
    data_folder.mkdir(parents=True, exist_ok=True)
    options: dict[str, Any] = (
        {"creationflags": subprocess.CREATE_NO_WINDOW}
        if os.name == "nt"
        else {"start_new_session": True}
    )
    with _system_dll_search():
        process = subprocess.Popen(
            command,
            # Python loads modules from the current folder. A library can write there, so it is not the install folder,
            # and with PYTHONSAFEPATH Python loads nothing from it.
            cwd=work_folder,
            env=clean_environment()
            | {"PYTHONPATH": str(folder.resolve()), "PYTHONSAFEPATH": "1"},
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=log,
            **options,
        )
    finished = threading.Event()
    cancelled = threading.Event()

    def watch() -> None:
        while not finished.wait(0.1):
            if cancel is not None and cancel.is_set():
                cancelled.set()
                stop(process)
                return

    watcher = threading.Thread(target=watch, name=f"Cancel {name}", daemon=True)
    watcher.start()
    facts = {
        "interface": INTERFACE,
        "freemocap_version": freemocap_version,
        "work_folder": str(work_folder),
        "data_folder": str(data_folder),
    }
    connection = _Connection(name, facts, work_folder, answers)
    try:
        outcome = connection.serve(process)
        if outcome is None:
            code = process.wait()
            outcome = (
                Outcome("nothing")
                if code == 0
                else Outcome(
                    "failed",
                    message="The plugin stopped with an error. Its log has the details.",
                )
            )
    except _BadMessage as error:
        outcome = Outcome(
            "failed",
            message=f"The plugin sent a message that FreeMoCap does not know: {error}",
        )
    finally:
        finished.set()
        watcher.join()
        stop(process)
    return (
        Outcome("cancelled")
        if cancelled.is_set() and outcome.kind != "imported"
        else outcome
    )


class _Connection:
    def __init__(
        self, name: str, facts: dict[str, Any], work_folder: Path, answers: Answers
    ) -> None:
        self.name, self.facts, self.work_folder, self.answers = (
            name,
            facts,
            work_folder,
            answers,
        )
        self.started = False
        self.outcome: Outcome | None = None

    def serve(self, process: subprocess.Popen[bytes]) -> Outcome | None:
        assert process.stdin is not None and process.stdout is not None
        while line := process.stdout.readline(MAX_LINE):
            message = self._parse(line)
            reply: dict[str, Any]
            try:
                reply = {"result": self._answer(message["method"], message["params"])}
            except _Refusal as refusal:
                reply = {
                    "error": {
                        "code": -32000,
                        "message": refusal.message,
                        "data": {"problems": refusal.problems},
                    }
                }
            if "id" in message:
                # The plugin ended, or a cancel closed the pipe: a closed file gives a ValueError.
                with contextlib.suppress(OSError, ValueError):
                    process.stdin.write(
                        json.dumps(
                            {"jsonrpc": "2.0", "id": message["id"], **reply}
                        ).encode()
                        + b"\n"
                    )
                    process.stdin.flush()
            elif "error" in reply:
                raise _BadMessage(reply["error"]["message"])
            if self.outcome is not None:
                return self.outcome
        return None

    def _parse(self, line: bytes) -> dict[str, Any]:
        try:
            message = json.loads(line)
        except ValueError as error:
            raise _BadMessage(f"{line[:80]!r} is not JSON") from error
        if (
            not isinstance(message, dict)
            or not isinstance(message.get("method"), str)
            or not isinstance(message.get("params"), dict)
        ):
            raise _BadMessage("each message needs a `method` and `params`")
        if not self.started and message["method"] != "start":
            raise _BadMessage("the first message must be `start`")
        return message

    def _answer(self, method: str, params: dict[str, Any]) -> Any:
        handler = _METHODS.get(method)
        if handler is None:
            raise _Refusal(f"This FreeMoCap does not know the message {method}.")
        try:
            return handler(self, **params)
        except TypeError as error:
            if (
                error.__traceback__ is not None and error.__traceback__.tb_next is None
            ):  # the call itself, and not a fault inside it
                raise _Refusal(
                    f"{method} has parameters that this FreeMoCap does not know: {error}"
                ) from error
            raise

    def start(self, interface: str) -> Any:
        self.started = True
        return self.facts

    def ask(
        self,
        schema: dict[str, Any],
        values: dict[str, Any] | None = None,
        errors: dict[str, str] | None = None,
    ) -> Any:
        if problems := screens.screen_problems(schema):
            raise _Refusal("FreeMoCap cannot draw this screen.", problems)
        shown, wrong = dict(values or {}), dict(errors or {})
        while True:
            given = self.answers.ask(schema, shown, wrong)
            wrong = screens.answer_errors(schema, given)
            if not wrong:
                return {"answers": given}
            shown = screens.without_hidden(schema, given)

    def progress(self, fraction: float | None, text: str) -> None:
        self.answers.progress(
            None if fraction is None else min(max(float(fraction), 0.0), 1.0), text
        )

    def notice(self, text: str) -> None:
        self.answers.notice(text)

    def picture(self, path: str, title: str = "") -> None:
        file = (self.work_folder / path).resolve()
        if (
            not file.is_relative_to(self.work_folder.resolve())
            or file.suffix.lower() not in (".png", ".jpg", ".jpeg")
            or not file.is_file()
        ):
            raise _Refusal(f"{path} is not a PNG or JPEG file of the work folder.")
        self.answers.picture(file, title)

    def open_address(self, address: str) -> None:
        parts = urlsplit(address)
        # `file:` and the addresses of other programs can start something on the computer.
        if parts.scheme != "https" and not (
            parts.scheme == "http"
            and parts.hostname in ("127.0.0.1", "localhost", "::1")
        ):
            raise _Refusal(f"{address} is not an https address.")
        self.answers.open_address(address)

    def models(self) -> Any:
        return {"models": self.answers.models()}

    def pipelines(self) -> Any:
        return {"pipelines": self.answers.pipelines()}

    def pipeline(self, key: str) -> Any:
        if (content := self.answers.pipeline(key)) is None:
            raise _Refusal(f"There is no pipeline {key} on this computer.")
        return {"pipeline": content}

    def pipeline_format(self) -> Any:
        return self.answers.pipeline_format()

    def check_pipeline(self, pipeline: dict[str, Any]) -> Any:
        return {"problems": self.answers.pipeline_problems(pipeline)}

    def claim_name(self, model_id: str) -> Any:
        return {"free": self.answers.claim_name(model_id)}

    def done(
        self, models: list[str], pipelines: list[str], landmark_schemas: list[str]
    ) -> Any:
        files = {
            "models": models,
            "pipelines": pipelines,
            "landmark_schemas": landmark_schemas,
        }
        keys: list[str] = []
        problems = result_problems(self.work_folder, files, self.name)
        if not problems:
            keys, problems = self.answers.store(self.work_folder, files)
        if problems:
            self.outcome = Outcome(
                "failed",
                message="\n".join(["FreeMoCap refused the import.", *problems]),
            )
            raise _Refusal("FreeMoCap refused the import.", problems)
        self.outcome = Outcome("imported", tuple(keys))
        return {"keys": keys}

    def fail(self, message: str) -> None:
        self.outcome = Outcome("failed", message=message)


_METHODS = {
    "start": _Connection.start,
    "screen.ask": _Connection.ask,
    "screen.progress": _Connection.progress,
    "screen.notice": _Connection.notice,
    "screen.picture": _Connection.picture,
    "screen.open_address": _Connection.open_address,
    "models.list": _Connection.models,
    "pipelines.list": _Connection.pipelines,
    "pipelines.get": _Connection.pipeline,
    "pipelines.format": _Connection.pipeline_format,
    "pipelines.check": _Connection.check_pipeline,
    "names.claim": _Connection.claim_name,
    "done": _Connection.done,
    "fail": _Connection.fail,
}


def clean_environment() -> dict[str, str]:
    """The environment of FreeMoCap without the settings of its own Python, which break the Python of the plugin."""
    clean = {
        name: value
        for name, value in os.environ.items()
        if not name.upper().startswith(("UV_", "PYTHON"))
        and name.upper() not in ("VIRTUAL_ENV", "MPLBACKEND")
    }
    if sys.platform == "linux":  # the frozen FreeMoCap puts its own libraries first
        original = clean.pop("LD_LIBRARY_PATH_ORIG", None)
        if original is not None:
            clean["LD_LIBRARY_PATH"] = original
        elif getattr(sys, "frozen", False):
            clean.pop("LD_LIBRARY_PATH", None)
    return clean | {"PYTHONUTF8": "1", "PYTHONNOUSERSITE": "1", "PYTHONUNBUFFERED": "1"}


@contextlib.contextmanager
def _system_dll_search() -> Iterator[None]:
    """On Windows, a program that the frozen FreeMoCap starts also searches its DLL folder. Not in this block."""
    folder = getattr(sys, "_MEIPASS", None) if sys.platform == "win32" else None
    if folder is None:
        yield
        return
    import ctypes

    ctypes.windll.kernel32.SetDllDirectoryW(None)
    try:
        yield
    finally:
        ctypes.windll.kernel32.SetDllDirectoryW(str(folder))


def stop(process: subprocess.Popen[bytes]) -> None:
    """Close the connection, which tells the plugin to end. After `CANCEL_SECONDS`, end it with each program that it started."""
    if process.stdin is not None:
        with contextlib.suppress(OSError):
            process.stdin.close()
    try:
        process.wait(CANCEL_SECONDS)
    except subprocess.TimeoutExpired:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/PID", str(process.pid), "/T", "/F"],
                capture_output=True,
                check=False,
            )
        else:
            with contextlib.suppress(ProcessLookupError):
                os.killpg(process.pid, signal.SIGKILL)
        process.wait()


__all__ = [
    "CANCEL_SECONDS",
    "Answers",
    "Outcome",
    "clean_environment",
    "run_plugin",
    "stop",
]
