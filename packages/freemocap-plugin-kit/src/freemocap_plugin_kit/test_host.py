"""The test host: it starts a plugin, answers its screens from a file, and checks what the plugin hands back.

    python -m freemocap_plugin_kit.test_host <plugin folder> --answers answers.json

The file: {"answers": [{...}, ...], "models": [...], "pipelines": [...], "taken_names": [...]}. Each screen takes the next answer.
A relative path of a file or a folder starts at the folder of the plugin.
An entry of `pipelines` has `key`, `name`, `description`, and in `pipeline` the content for `get_pipeline`.
A field with no answer takes its default. With skellytracker in the same environment, it also runs the checks of skellytracker.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import sys
import tempfile
from pathlib import Path
from typing import Any

from freemocap_plugin_kit import INTERFACE
from freemocap_plugin_kit.converter import MODEL_VERSION
from freemocap_plugin_kit.description import DescriptionError, read_description, why_not
from freemocap_plugin_kit.running import Outcome, run_plugin
from freemocap_plugin_kit.screens import kind_of, without_hidden


class ScriptEndedError(RuntimeError):
    """The plugin asked more than the file answers."""


class ScriptedAnswers:
    """The answers of a file. `shown` has what a user would have seen, without the hidden fields."""

    def __init__(self, script: dict[str, Any] | None = None) -> None:
        self.script = script or {}
        self.left = list(self.script.get("answers", []))
        self.shown: list[tuple[str, Any]] = []
        self.folder = Path()

    def _show(self, kind: str, what: Any) -> None:
        self.shown.append((kind, what))

    def ask(
        self, schema: dict[str, Any], values: dict[str, Any], errors: dict[str, str]
    ) -> dict[str, Any]:
        title = schema.get("title", "a screen")
        if not self.left:
            raise ScriptEndedError(
                f"The plugin shows {title!r}, and the file has no answer left. Fields: {', '.join(schema['properties'])}. Errors: {errors or 'none'}."
            )
        defaults = {
            name: field["default"]
            for name, field in schema["properties"].items()
            if "default" in field
        }
        given = {**defaults, **self.left.pop(0)}
        for name, field in schema["properties"].items():
            if kind_of(field) in ("folder", "file") and given.get(name):
                given[name] = str(self.folder / given[name])
        self._show(
            "screen",
            {
                "title": title,
                "errors": errors,
                "answers": without_hidden(schema, given),
            },
        )
        return given

    def progress(self, fraction: float | None, text: str) -> None:
        self._show("progress", (fraction, text))

    def notice(self, text: str) -> None:
        self._show("notice", text)

    def picture(self, path: Path, title: str) -> None:
        self._show("picture", (path.name, title))

    def open_address(self, address: str) -> None:
        self._show("address", address)

    def models(self) -> list[dict[str, Any]]:
        return self.script.get("models", [])

    def pipelines(self) -> list[dict[str, Any]]:
        return [
            {name: value for name, value in entry.items() if name != "pipeline"}
            for entry in self.script.get("pipelines", [])
        ]

    def pipeline(self, key: str) -> dict[str, Any] | None:
        for entry in self.script.get("pipelines", []):
            if entry["key"] == key:
                return entry.get("pipeline", {})
        return None

    def pipeline_format(self) -> dict[str, Any]:
        return self.script.get("pipeline_format", {})

    def pipeline_problems(self, pipeline: dict[str, Any]) -> list[str]:
        return []

    def claim_name(self, model_id: str) -> bool:
        free = model_id not in self.script.get("taken_names", [])
        self._show("name", (model_id, "free" if free else "taken"))
        return free

    def store(
        self, work_folder: Path, files: dict[str, list[str]]
    ) -> tuple[list[str], list[str]]:
        problems = skellytracker_problems(work_folder)
        self._show(
            "check",
            "skellytracker is not in this environment, so its rules were not checked"
            if problems is None
            else "checked by skellytracker",
        )
        for advice in self._advice(work_folder, files["models"]):
            self._show("advice", advice)
        return [f"{Path(path).stem}" for path in files["models"]], [
            *(problems or []),
            *private_paths(work_folder),
        ]

    def _advice(self, work_folder: Path, models: list[str]) -> list[str]:
        """What the author guide asks of each converter plugin, and FreeMoCap does not demand."""
        import yaml

        found = []
        for path in models:
            data = yaml.safe_load((work_folder / path).read_text(encoding="utf-8"))
            version = data["source"].get("version")
            if version != MODEL_VERSION:
                found.append(
                    f"{path}: `source.version` is {version}. Use converter.source(), which gives {MODEL_VERSION}."
                )
        if not any(kind == "picture" for kind, _ in self.shown):
            found.append(
                "The plugin showed no picture of what the converted model finds."
            )
        if not any(kind == "notice" for kind, _ in self.shown):
            found.append(
                "The plugin did not tell how much the converted model differs from the original."
            )
        return found


def private_paths(work_folder: Path) -> list[str]:
    """A problem for each ONNX file that holds the path of a folder of this user."""
    places = {str(place) for place in (Path.home(), work_folder)}
    needles = {
        form.encode()
        for place in places
        for form in (place, place.replace("\\", "/"), place.replace("\\", "\\\\"))
    }
    return [
        f"{file.relative_to(work_folder).as_posix()}: holds the path of a folder of the user. Remove it before you calculate the SHA-256."
        for file in work_folder.rglob("*.onnx")
        if any(needle in file.read_bytes() for needle in needles)
    ]


def skellytracker_problems(work_folder: Path) -> list[str] | None:
    """What skellytracker says about the work folder as a user root. None when it is not in this environment."""
    if importlib.util.find_spec("skellytracker") is None:
        return None
    from skellytracker.core.detectors.catalog import discover_sidecars, list_detectors
    from skellytracker.core.pipelines.catalog import scan_pipelines
    from skellytracker.core.pipelines.offers import list_pipeline_offers

    root = work_folder.resolve()
    pipelines = root / "pipelines"
    models = [
        entry
        for entry in list_detectors(work_folder, full_hash=True)
        if entry.sidecar_path and entry.sidecar_path.resolve().is_relative_to(root)
    ]
    keys = {
        entry.key
        for entry in scan_pipelines(work_folder)
        if entry.path.resolve().is_relative_to(pipelines)
    }
    problems = [
        f"{entry.key}: {entry.unavailable_reason}"
        for entry in models
        if not entry.available
    ]
    # An offer has no problem when FreeMoCap must only download a model of its own for the pipeline.
    problems += [
        f"{offer.key}: {offer.problem}"
        for offer in list_pipeline_offers(work_folder)
        if offer.key in keys and offer.problem
    ]
    found = len(models) + len(keys)
    expected = len(discover_sidecars(work_folder)) + len(
        list(pipelines.glob("*.pipeline.yaml"))
    )
    return (
        problems
        if found == expected
        else [*problems, f"skellytracker lists {found} of {expected} files."]
    )


def try_plugin(
    folder: Path,
    answers: ScriptedAnswers,
    *,
    python: str,
    work_folder: Path,
    data_folder: Path,
    log: Any,
    cancel: Any = None,
) -> Outcome:
    description = read_description(folder)
    if reason := why_not(description, INTERFACE):
        return Outcome("failed", message=reason)
    answers.folder = folder.resolve()
    return run_plugin(
        [python, "-m", description.module],
        name=description.name,
        folder=folder,
        work_folder=work_folder,
        data_folder=data_folder,
        answers=answers,
        log=log,
        freemocap_version=INTERFACE,
        cancel=cancel,
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="python -m freemocap_plugin_kit.test_host",
        description="Launch a plugin with the answers of a file.",
    )
    parser.add_argument("folder", type=Path)
    parser.add_argument("--answers", type=Path, help="the JSON file with the answers")
    parser.add_argument(
        "--python", help="the Python of the plugin; the default is the one in its .venv"
    )
    parser.add_argument("--keep", type=Path, help="keep the work folder here")
    options = parser.parse_args()
    folder = options.folder.resolve()
    python = options.python or str(
        folder
        / ".venv"
        / ("Scripts/python.exe" if sys.platform == "win32" else "bin/python")
    )
    if not Path(python).exists():
        parser.error(
            f"{python} does not exist. Run `uv sync` in {folder}, or give --python."
        )
    # The plugin runs in another folder, so a relative path must become absolute here.
    keep = options.keep and options.keep.resolve()
    answers = ScriptedAnswers(
        json.loads(options.answers.read_text(encoding="utf-8"))
        if options.answers
        else None
    )
    with tempfile.TemporaryDirectory(
        prefix="freemocap-plugin-", ignore_cleanup_errors=True
    ) as temporary:
        place = Path(temporary)
        with (place / "log.txt").open("w+b") as log:
            try:
                outcome = try_plugin(
                    folder,
                    answers,
                    python=python,
                    work_folder=keep or place / "work",
                    data_folder=place / "data",
                    log=log,
                )
            except (DescriptionError, ScriptEndedError) as error:
                outcome = Outcome("failed", message=str(error))
            log.seek(0)
            text = log.read().decode("utf-8", "replace")
    for kind, what in answers.shown:
        print(f"{kind:9} {what}")
    if text.strip():
        print(f"--- log of the plugin\n{text.rstrip()}\n---")
    print(
        f"{outcome.kind}: {', '.join(outcome.keys) or outcome.message or 'the plugin ended with no import'}"
    )
    return 0 if outcome.kind == "imported" else 1


if __name__ == "__main__":
    sys.exit(main())
