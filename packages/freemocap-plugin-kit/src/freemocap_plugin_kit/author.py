"""The side of the plugin: what the author of a plugin calls. Standard library only."""
from __future__ import annotations

import _thread
import json
import os
import queue
import signal
import sys
import threading
import traceback
from pathlib import Path
from typing import Any, Callable, Iterable, Mapping, Sequence

from freemocap_plugin_kit import screens
from freemocap_plugin_kit.converter import model_id


class PluginError(Exception):
    """Raise it with one sentence for the user. FreeMoCap shows the sentence, and the plugin ends."""


class RefusedError(PluginError):
    """FreeMoCap refused what the plugin handed back. `problems` has each reason."""

    def __init__(self, message: str, problems: Sequence[str] = ()) -> None:
        super().__init__("\n".join([message, *problems]))
        self.problems = tuple(problems)


def connect() -> Host:
    """Take the connection to FreeMoCap. Call it one time, before anything prints.

    After it, `print` and the output of other programs go to the log, because the standard output carries the messages.
    """
    # A shell that starts FreeMoCap with `&` makes each program below it ignore SIGINT, and then `interrupt_main` of a cancel does nothing.
    if (
        signal.getsignal(signal.SIGINT) is signal.SIG_IGN
        and threading.current_thread() is threading.main_thread()
    ):
        signal.signal(signal.SIGINT, signal.default_int_handler)
    sys.stdout.flush()
    incoming, outgoing = os.dup(0), os.dup(1)
    nothing = os.open(os.devnull, os.O_RDONLY)
    # A program that the plugin starts gets these two: it can neither read a message nor write between two messages.
    os.dup2(nothing, 0)
    os.dup2(2, 1)
    os.close(nothing)
    return Host(
        os.fdopen(incoming, "r", encoding="utf-8", newline="\n"),
        os.fdopen(outgoing, "w", encoding="utf-8", newline="\n"),
    )


class Host:
    """FreeMoCap, as the plugin sees it. Use it as a context manager: an error in the block then reaches the user."""

    def __init__(self, incoming: Any, outgoing: Any) -> None:
        self._incoming, self._outgoing = incoming, outgoing
        self._replies: queue.Queue[Any] = queue.Queue()
        self._lock = threading.Lock()
        self._last_id = 0
        self._ended = False
        threading.Thread(target=self._read, name="FreeMoCap", daemon=True).start()
        from freemocap_plugin_kit import INTERFACE

        facts = self._request("start", {"interface": INTERFACE})
        self.work_folder = Path(facts["work_folder"])
        """Write the files of the import here. FreeMoCap deletes the folder after the launch."""
        self.data_folder = Path(facts["data_folder"])
        """Keep here what the plugin must remember between two launches, for example a sign-in."""
        self.freemocap_version: str = facts["freemocap_version"]

    # -- screens -----------------------------------------------------------------------------

    def ask(
        self, screen: Any, refuse: Callable[[Any], Mapping[str, str]] | None = None
    ) -> Any:
        """Show a screen and return the answer.

        `screen` is a Pydantic class, and the answer is an object of it. When Pydantic refuses an answer, the screen
        shows again with the reasons. `screen` can also be a JSON Schema, and the answer is then a dictionary.
        `refuse` gets an answer that fits. It returns a sentence for each field that the user must change, or nothing.
        """
        plain = isinstance(screen, Mapping)
        schema = dict(screen) if plain else screens.flatten(screen.model_json_schema())
        if not plain and schema.get("title") == screen.__name__:
            schema["title"] = screens.words(screen.__name__)
        values: dict[str, Any] = {}
        errors: dict[str, str] = {}
        while True:
            answers = self._request(
                "screen.ask", {"schema": schema, "values": values, "errors": errors}
            )["answers"]
            try:
                answer = answers if plain else screen.model_validate(answers)
                errors = dict(refuse(answer) or {}) if refuse else {}
                if not errors:
                    return answer
            except ValueError as error:  # the validation error of Pydantic is a ValueError
                if not hasattr(error, "errors"):
                    raise
                errors = {
                    str(item["loc"][0]) if item["loc"] else "": _sentence(item)
                    for item in error.errors()
                }
            values = screens.without_hidden(schema, answers)

    def ask_name(self, screen: Any, ends: Sequence[str] = ("",)) -> Any:
        """Show the last screen, which has the field `name`, until the name is free. Return the answer.

        The id of the model is `converter.model_id(name)`. An import with more models gives the end of each id, for example
        `("", "-detector")`.
        """

        def taken(answer: Any) -> dict[str, str]:
            name = answer["name"] if isinstance(screen, Mapping) else answer.name
            if all(self.claim_name(model_id(name) + end) for end in ends):
                return {}
            return {"name": "Another model has this name. Give another name."}

        return self.ask(screen, taken)

    def choose(
        self,
        title: str,
        options: Mapping[Any, str] | Iterable[str],
        description: str = "",
    ) -> Any:
        """Show a pick list that the plugin made while it ran. `options` has the text of each value. Return the value."""
        texts = (
            options
            if isinstance(options, Mapping)
            else {option: option for option in options}
        )
        field = {
            "title": title,
            "oneOf": [{"const": value, "title": text} for value, text in texts.items()],
        }
        schema = {
            "title": title,
            "type": "object",
            "properties": {"choice": field},
            "required": ["choice"],
        }
        if description:
            schema["description"] = description
        return self.ask(schema)["choice"]

    def progress(self, fraction: float | None, text: str) -> None:
        """Tell how far the work is: 0 to 1, or None when the plugin cannot know it."""
        self._send("screen.progress", {"fraction": fraction, "text": text})

    def notice(self, text: str) -> None:
        """Show a sentence that needs no answer."""
        self._send("screen.notice", {"text": text})

    def show_picture(self, path: Path | str, title: str = "") -> None:
        """Show a PNG or JPEG file of the work folder."""
        self._send("screen.picture", {"path": self._relative(path), "title": title})

    def open_address(self, address: str) -> None:
        """Open a page in the browser of the user, for example to sign in."""
        self._send("screen.open_address", {"address": address})

    # -- questions about FreeMoCap ------------------------------------------------------------

    def list_models(self) -> list[dict[str, Any]]:
        """The models on this computer: `key`, `name`, `roles` and `sizes`."""
        return self._request("models.list", {})["models"]

    def list_pipelines(self) -> list[dict[str, Any]]:
        """The pipelines on this computer: `key`, `name` and `description`."""
        return self._request("pipelines.list", {})["pipelines"]

    def get_pipeline(self, key: str) -> dict[str, Any]:
        """The content of an installed pipeline, to start your own from it. Give the result your own `pipeline_id` and `source`."""
        return self._request("pipelines.get", {"key": key})["pipeline"]

    def pipeline_format(self) -> dict[str, Any]:
        """What a pipeline can contain."""
        return self._request("pipelines.format", {})

    def check_pipeline(self, pipeline: Mapping[str, Any]) -> list[str]:
        """Each problem of a pipeline draft. It can use only models that are on this computer already."""
        return self._request("pipelines.check", {"pipeline": dict(pipeline)})[
            "problems"
        ]

    def claim_name(self, model_id: str) -> bool:
        """Ask for a model ID before a long conversion.

        When an older import has it, FreeMoCap asks the user if the new one may replace it. False: take another ID.
        """
        return self._request("names.claim", {"model_id": model_id})["free"]

    # -- the end ------------------------------------------------------------------------------

    def done(
        self,
        *,
        models: Sequence[Path | str],
        pipelines: Sequence[Path | str] = (),
        landmark_schemas: Sequence[Path | str] = (),
    ) -> list[str]:
        """Hand over the YAML files of the work folder. Return the keys that FreeMoCap stored. It is the last call.

        Raise `RefusedError` when FreeMoCap refuses the files. Then nothing is stored.
        """
        files = {
            "models": models,
            "pipelines": pipelines,
            "landmark_schemas": landmark_schemas,
        }
        stored = self._request(
            "done",
            {
                name: [self._relative(path) for path in paths]
                for name, paths in files.items()
            },
        )
        self._ended = True
        return stored["keys"]

    def __enter__(self) -> Host:
        return self

    def __exit__(self, kind: Any, error: BaseException | None, trace: Any) -> None:
        if isinstance(error, PluginError):
            self._send("fail", {"message": str(error)})
            self._ended = True
            raise SystemExit(1)
        if isinstance(error, KeyboardInterrupt):  # the user cancelled
            raise SystemExit(1)
        if error is not None and not isinstance(error, SystemExit):
            traceback.print_exception(kind, error, trace)
            raise SystemExit(1)
        self._ended = True

    # -- the messages -------------------------------------------------------------------------

    def _relative(self, path: Path | str) -> str:
        return (
            (self.work_folder / path)
            .resolve()
            .relative_to(self.work_folder.resolve())
            .as_posix()
        )

    def _write(self, message: dict[str, Any]) -> None:
        # One line for each message: `json.dumps` writes a line break in a text as `\n`.
        with self._lock:
            self._outgoing.write(
                json.dumps({"jsonrpc": "2.0", **message}, ensure_ascii=False) + "\n"
            )
            self._outgoing.flush()

    def _send(self, method: str, params: dict[str, Any]) -> None:
        self._write({"method": method, "params": params})

    def _request(self, method: str, params: dict[str, Any]) -> Any:
        self._last_id += 1
        self._write({"id": self._last_id, "method": method, "params": params})
        reply = self._replies.get()
        if reply is None:
            raise KeyboardInterrupt
        if "error" in reply:
            error = reply["error"]
            raise RefusedError(
                error["message"], (error.get("data") or {}).get("problems", ())
            )
        return reply["result"]

    def _read(self) -> None:
        for line in self._incoming:
            self._replies.put(json.loads(line))
        # FreeMoCap closed the connection: the user cancelled, or FreeMoCap ended.
        self._replies.put(None)
        if not self._ended:
            _thread.interrupt_main()


def _sentence(item: dict[str, Any]) -> str:
    """The text of the author. Pydantic puts "Value error, " before it in `msg`."""
    raised = item.get("ctx", {}).get("error")
    return str(raised) if isinstance(raised, Exception) else item["msg"]
