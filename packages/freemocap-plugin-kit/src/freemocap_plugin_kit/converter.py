"""What each converter plugin must do in the same way. Standard library, and `pyyaml` to write the files."""
from __future__ import annotations

import copy
import re
from pathlib import Path
from typing import Any, Iterable, Mapping, NamedTuple, Optional, Sequence

MODEL_VERSION = "1.0.0"
"""The version of each imported model and pipeline. A new import with the same name replaces the old one, so there is no second version."""
LICENSES = {
    "Apache-2.0": "Apache-2.0",
    "MIT": "MIT",
    "CC-BY-4.0": "CC-BY-4.0",
    "CC-BY-NC-4.0": "CC-BY-NC-4.0",
    "AGPL-3.0-or-later": "AGPL-3.0-or-later",
    "unknown": "I do not know",
}
"""The choices for the license of a model, with their texts. In a Pydantic class: `Literal[tuple(LICENSES)]`."""
WINDOWS_NAMES = re.compile(r"con|prn|aux|nul|com[0-9]|lpt[0-9]")
"""Older versions of Windows refuse a file or a folder with one of these names."""


# -- names -------------------------------------------------------------------------------------


def model_id(name: str) -> str:
    """The id of the model and the pipeline that the user calls `name`. Each name gives a valid id.

    It has 40 characters or fewer, so there is space for an end such as `-detector`.
    """
    words = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40].rstrip("-")
    if words[:1].isalpha() and not WINDOWS_NAMES.fullmatch(words):
        return words
    return f"model-{words}"[:40].rstrip("-")


def model_key(plugin: str, model: str) -> str:
    """The `key` of an imported model in a pipeline."""
    return f"{model}@{plugin}=={MODEL_VERSION}"


def schema_name(plugin: str, model: str) -> str:
    """The name of the landmark schema of a model that has its own points."""
    return f"{plugin}_{model}".replace("-", "_")


def point_names(names: Iterable[Any]) -> list[str]:
    """The names in the form that a sidecar permits, with no space and no `/`. A ValueError has a sentence for the user."""
    clean = [re.sub(r"[\s/]+", "_", str(name).strip()) for name in names]
    if not all(clean):
        raise ValueError("A point has no name.")
    double = sorted({name for name in clean if clean.count(name) > 1})
    if double:
        raise ValueError(f"More than one point has the name {double[0]}.")
    return clean


def class_names(names: Iterable[Any]) -> list[Optional[str]]:
    """The names of the classes of a detector. An empty one is a place that has no class. A ValueError has a sentence for the user."""
    clean = [str(name).strip() if name is not None else "" for name in names]
    double = sorted({name for name in clean if name and clean.count(name) > 1})
    if double:
        raise ValueError(f"More than one class has the name {double[0]}.")
    if not any(clean):
        raise ValueError("No class has a name.")
    return [name or None for name in clean]


# -- files -------------------------------------------------------------------------------------


def source(plugin: str) -> dict[str, str]:
    """The `source` of a sidecar and of a pipeline."""
    return {"name": plugin, "version": MODEL_VERSION}


def license_block(license_id: str) -> dict[str, Any]:
    """The `license` of a sidecar, for one of `LICENSES` or the license that your library demands."""
    model = {"id": license_id}
    if license_id == "unknown":
        model["unknown_reason"] = "The user did not know the license of the model."
    return {
        "model": model,
        "training_data": "unknown",
        "training_data_unknown_reason": "The user imported the model and did not name the training images.",
    }


def model_folder(work_folder: Path, plugin: str, model: str) -> Path:
    """Make the folder of the ONNX files and the sidecar of a model."""
    folder = work_folder / plugin / model
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def write_files(
    work_folder: Path,
    models: Sequence[Mapping[str, Any]],
    pipelines: Sequence[Mapping[str, Any]] = (),
    landmark_schemas: Sequence[Mapping[str, Any]] = (),
) -> dict[str, list[Path]]:
    """Write each sidecar, pipeline and schema in its place. Return the arguments of `Host.done`."""
    return {
        "models": [
            _write(
                model_folder(work_folder, data["source"]["name"], data["model_id"])
                / f"{data['model_id']}.yaml",
                data,
            )
            for data in models
        ],
        "pipelines": [
            _write(
                work_folder / "pipelines" / f"{data['pipeline_id']}.pipeline.yaml", data
            )
            for data in pipelines
        ],
        "landmark_schemas": [
            _write(work_folder / "landmark_schemas" / f"{data['name']}.yaml", data)
            for data in landmark_schemas
        ],
    }


def _write(path: Path, data: Mapping[str, Any]) -> Path:
    import yaml

    class Dumper(yaml.SafeDumper):
        def ignore_aliases(self, data: Any) -> bool:
            return True  # a value that is in two places is written two times

    text = yaml.dump(dict(data), Dumper=Dumper, sort_keys=False, allow_unicode=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode("utf-8"))  # the same line ends on each system
    return path


# -- a model that finds only boxes ----------------------------------------------------------------


class DetectorPlace(NamedTuple):
    """An installed pipeline, and the detector in it that the model of the user replaces."""

    pipeline: dict[str, Any]
    node: int
    keep: Optional[str]
    """The one class to track, or None for each class."""


def ask_detector_place(
    host: Any, classes: Sequence[Optional[str]]
) -> Optional[DetectorPlace]:
    """Ask which installed pipeline gets a model that finds only boxes. None: import only the model."""
    detectors = {
        model["key"].partition("==")[0]
        for model in host.list_models()
        if list(model["roles"]) == ["object_detector"]
    }
    offers = {}
    for entry in host.list_pipelines():
        pipeline = host.get_pipeline(entry["key"])
        nodes = [
            number
            for number, node in enumerate(pipeline["nodes"])
            if node["type"] == "onnx_model"
            and node["params"]["key"].partition("==")[0] in detectors
        ]
        if len(nodes) == 1:
            offers[entry["key"]] = (pipeline, nodes[0])
    if not offers:
        host.notice(
            "This model finds boxes, not points, and no pipeline here can use it. Only the model is imported, and it does not track by itself."
        )
        return None
    key = host.choose(
        "Which pipeline gets this model?",
        {
            **{key: pipeline["name"] for key, (pipeline, _) in offers.items()},
            "": "No pipeline. Import only the model",
        },
        "This model finds boxes, not points. A pipeline can use it to find the subject, and then its own model finds the points. "
        "You get a copy, and the pipeline itself does not change.",
    )
    if not key:
        return None
    keep, named = None, {n: name for n, name in enumerate(classes) if name}
    if len(named) > 1:
        number = host.choose(
            "What must the pipeline track?",
            {**named, -1: "Each of these"},
            "The model of the pipeline that finds the points must know it. The built-in pipelines find the points of a person.",
        )
        keep = classes[number] if number >= 0 else None
    return DetectorPlace(*offers[key], keep)


def detector_pipeline(
    place: DetectorPlace, plugin: str, model: str, name: str, size: str
) -> dict[str, Any]:
    """A copy of the pipeline that finds the subject with the model of the user."""
    ours = copy.deepcopy(place.pipeline)
    old = ours["nodes"][place.node]
    # The other settings are only for the old detector: its hash, its precision and its decode.
    kept = {
        key: old["params"][key]
        for key in ("max_instances", "execution_provider", "ep_options")
        if key in old["params"]
    }
    old.pop("description", None)
    old["params"] = {"key": model_key(plugin, model), "size": size, **kept}
    if place.keep is not None:
        old["params"]["object_decode"] = {"keep_classes": [place.keep]}
    ours.update(
        pipeline_id=model,
        name=name,  # with the old name in it, the names would pile up
        source=source(plugin),
        description=f"The pipeline {place.pipeline['name']}. The imported model {name} finds the subject.",
    )
    return ours
