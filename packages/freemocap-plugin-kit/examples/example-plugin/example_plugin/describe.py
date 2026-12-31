"""The files that tell FreeMoCap how to run the model: the landmark schema, the sidecar and the pipeline.

The rules of these files are in the specs of skellytracker.
"""
from pathlib import Path

from freemocap_plugin_kit import converter

from example_plugin.convert import STRIDE, Project

PLUGIN = "example"


def describe(
    work_folder: Path,
    project: Project,
    name: str,
    size: int,
    onnx_name: str,
    sha256: str,
    license_id: str,
) -> dict[str, list[Path]]:
    model = converter.model_id(name)
    points = converter.point_names(project.points)
    schema = {
        "name": converter.schema_name(PLUGIN, model),
        "source": f"The project of the user: {name}",
        "groups": [{"name": "points", "points": points}],
    }
    cells = size // STRIDE
    sidecar = {
        "schema_version": "2.0.0-alpha.2",
        "source": converter.source(PLUGIN),
        "model_id": model,
        "display_name": name,
        "role": ["keypoint_detector"],
        "license": converter.license_block(license_id),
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
        "pipeline_id": model,
        "name": name,
        "description": f"{len(points)} points of an example project.",
        "source": converter.source(PLUGIN),
        "nodes": [
            {
                "id": "subject",
                "type": "onnx_model",
                "inputs": {"image": "frame.image"},
                "params": {
                    "key": converter.model_key(PLUGIN, model),
                    "size": f"{size}x{size}",
                },
            }
        ],
        "outputs": {"keypoints": "subject.keypoints"},
    }
    return converter.write_files(work_folder, [sidecar], [pipeline], [schema])
