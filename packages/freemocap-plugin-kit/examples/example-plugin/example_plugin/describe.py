"""The files that tell FreeMoCap how to run the model: the landmark schema, the sidecar and the pipeline.

The rules of these files are in the specs of skellytracker.
"""
import re
from pathlib import Path
from typing import Any

import yaml

from example_plugin.convert import STRIDE, Project

PLUGIN = "example"
VERSION = "1.0.0"


def model_id_for(name: str) -> str:
    words = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:40]
    return words if words[:1].isalpha() else f"model-{words}".rstrip("-")


def write_files(
    work_folder: Path,
    project: Project,
    name: str,
    size: int,
    onnx_name: str,
    sha256: str,
    license_id: str,
) -> dict[str, list[Path]]:
    model_id = model_id_for(name)
    points = [re.sub(r"[\s/]+", "_", point) for point in project.points]
    schema = {
        "name": f"{PLUGIN}_{model_id.replace('-', '_')}",
        "source": f"The project of the user: {name}",
        "groups": [{"name": "points", "points": points}],
    }
    cells = size // STRIDE
    sidecar = {
        "schema_version": "2.0.0-alpha.2",
        "source": {"name": PLUGIN, "version": VERSION},
        "model_id": model_id,
        "display_name": name,
        "role": ["keypoint_detector"],
        "license": {
            "model": {"id": license_id},
            "training_data": "unknown",
            "training_data_unknown_reason": "The user did not name the training images.",
        },
        "input": {
            "name": "image",
            "dtype": {"fp32": "float32"},
            "color_format": "rgb",
            "normalization": "imagenet",
            "resize": {"method": "fit", "pad_value": 0, "interpolation": "linear"},
        },
        "batching": {"batch": 3, "batch_conversion": {"profile_id": "static-batch-v1"}},
        "outputs": [
            {
                "name": "heatmap",
                "dtype": {"fp32": "float32"},
                "shape": [-1, len(points), -1, -1],
                "semantic": "heatmap",
            }
        ],
        "keypoint": {
            "estimator_type": "bottom_up",
            "geometry": "2d",
            "landmark_schema": schema["name"],
            "point_names": points,
            "skeletons": [{"name": "project", "edges": []}],
            "decode": {
                "method": "heatmap",
                "score_activation": "sigmoid",
                "stride": STRIDE,
                "cell_offset": 0.5,
                "refinement": "none",
            },
        },
        "sizes": {
            f"{size}x{size}": {
                "input": {
                    "shape": [-1, 3, size, size],
                    "resize": {"target_size": [size, size]},
                },
                "onnx": {
                    "precision_artifacts": {
                        "fp32": {"filename": onnx_name, "sha256": sha256}
                    },
                    "output_shapes": [[3, len(points), cells, cells]],
                },
            }
        },
    }
    pipeline = {
        "schema_version": "2.0.0-alpha.3",
        "pipeline_id": model_id,
        "name": name,
        "description": f"{len(points)} points of an example project.",
        "source": {"name": PLUGIN, "version": VERSION},
        "nodes": [
            {
                "id": "subject",
                "type": "onnx_model",
                "inputs": {"image": "frame.image"},
                "params": {
                    "key": f"{model_id}@{PLUGIN}=={VERSION}",
                    "size": f"{size}x{size}",
                },
            }
        ],
        "outputs": {"keypoints": "subject.keypoints"},
    }
    return {
        "landmark_schemas": [
            _write(work_folder / "landmark_schemas" / f"{schema['name']}.yaml", schema)
        ],
        "models": [
            _write(work_folder / PLUGIN / model_id / f"{model_id}.yaml", sidecar)
        ],
        "pipelines": [
            _write(work_folder / "pipelines" / f"{model_id}.pipeline.yaml", pipeline)
        ],
    }


def _write(path: Path, data: dict[str, Any]) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        yaml.safe_dump(data, sort_keys=False, allow_unicode=True),
        encoding="utf-8",
        newline="\n",
    )
    return path
