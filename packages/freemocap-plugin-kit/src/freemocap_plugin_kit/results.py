"""The checks of what a converter plugin hands back that need no skellytracker: places, names and hashes. Python 3.11 or newer.

The rules of the sidecars and the pipelines are in skellytracker, which checks the files after this module.
"""
from __future__ import annotations

import hashlib
import re
from pathlib import Path
from typing import Any

import yaml

from freemocap_plugin_kit.description import WINDOWS_NAMES

MODEL_ID = re.compile(r"[a-z][a-z0-9-]{0,49}")


def result_problems(
    work_folder: Path, files: dict[str, list[str]], plugin: str
) -> list[str]:
    """Each reason to refuse the files. `files` has the paths of the YAML files, relative to the work folder."""
    if not files["models"]:
        return ["The plugin handed back no model."]
    problems: list[str] = []
    for group, check in (
        ("landmark_schemas", _schema),
        ("models", _model),
        ("pipelines", _pipeline),
    ):
        for path in files[group]:
            file = (work_folder / path).resolve()
            if not file.is_relative_to(work_folder.resolve()):
                problems.append(f"{path}: is not in the work folder.")
                continue
            try:
                data = yaml.safe_load(file.read_text(encoding="utf-8"))
            except (OSError, ValueError, yaml.YAMLError) as error:
                problems.append(f"{path}: cannot be read: {error}")
                continue
            if not isinstance(data, dict):
                problems.append(f"{path}: is not a YAML mapping.")
                continue
            problems += [
                f"{path}: {problem}"
                for problem in check(work_folder, Path(path).as_posix(), data, plugin)
            ]
    return problems


def _source(data: dict[str, Any]) -> Any:
    source = data.get("source")
    return source.get("name") if isinstance(source, dict) else None


def _identity(
    path: str, data: dict[str, Any], key: str, plugin: str, place: str
) -> list[str]:
    identifier = data.get(key)
    if not isinstance(identifier, str) or not MODEL_ID.fullmatch(identifier):
        return [
            f"`{key}` needs 1 to 50 characters of a to z, 0 to 9 and `-`, and starts with a letter."
        ]
    if WINDOWS_NAMES.fullmatch(identifier):
        return [f"`{key}` is {identifier}, which Windows keeps for itself."]
    problems = []
    if _source(data) != plugin:
        problems.append(f"`source.name` must be the name of the plugin, {plugin}.")
    if path != (expected := place.format(plugin=plugin, id=identifier)):
        problems.append(f"must be at {expected}.")
    return problems


def _model(
    work_folder: Path, path: str, data: dict[str, Any], plugin: str
) -> list[str]:
    problems = _identity(path, data, "model_id", plugin, "{plugin}/{id}/{id}.yaml")
    sizes = data.get("sizes")
    if not isinstance(sizes, dict) or not sizes:
        return [*problems, "has no `sizes`."]
    folder = (work_folder / path).parent.resolve()
    for size, entry in sizes.items():
        artifacts = (
            entry.get("onnx", {}).get("precision_artifacts")
            if isinstance(entry, dict) and isinstance(entry.get("onnx"), dict)
            else None
        )
        if not isinstance(artifacts, dict) or not artifacts:
            problems.append(f"the size {size} names no ONNX file.")
            continue
        for artifact in artifacts.values():
            name = artifact.get("filename") if isinstance(artifact, dict) else None
            file = (folder / str(name)).resolve()
            if name is None or file.parent != folder or not file.is_file():
                problems.append(f"the ONNX file {name} is not beside the sidecar.")
            elif hashlib.sha256(file.read_bytes()).hexdigest() != artifact.get(
                "sha256"
            ):
                problems.append(
                    f"the ONNX file {name} has another SHA-256 than the sidecar says."
                )
    return problems


def _pipeline(
    work_folder: Path, path: str, data: dict[str, Any], plugin: str
) -> list[str]:
    return _identity(path, data, "pipeline_id", plugin, "pipelines/{id}.pipeline.yaml")


def _schema(
    work_folder: Path, path: str, data: dict[str, Any], plugin: str
) -> list[str]:
    name, start = data.get("name"), plugin.replace("-", "_") + "_"
    if not isinstance(name, str) or not name.startswith(start):
        return [
            f"`name` must start with {start}, so that no plugin replaces a schema of another."
        ]
    return (
        []
        if path == f"landmark_schemas/{name}.yaml"
        else [f"must be at landmark_schemas/{name}.yaml."]
    )
