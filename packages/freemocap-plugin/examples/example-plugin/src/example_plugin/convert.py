"""The convert step: from a project of the user to an ONNX file. It knows nothing about FreeMoCap, so a publishing script can call it too."""
import hashlib
from dataclasses import dataclass
from pathlib import Path

import onnx
from onnx import TensorProto, helper

STRIDE = 8


@dataclass(frozen=True)
class Project:
    """What the project says. A real plugin reads this from the files of its library."""

    name: str
    points: tuple[str, ...]


def read_project(folder: Path) -> Project:
    lines = [
        line.strip()
        for line in (folder / "points.txt").read_text(encoding="utf-8").splitlines()
    ]
    return Project(folder.name, tuple(line for line in lines if line))


def convert(project: Project, size: int, file: Path) -> str:
    """Write the ONNX file and return its SHA-256. The model has a heatmap for each point, made from the red channel."""
    points = len(project.points)
    nodes = [
        helper.make_node(
            "AveragePool",
            ["image"],
            ["small"],
            kernel_shape=[STRIDE, STRIDE],
            strides=[STRIDE, STRIDE],
        ),
        helper.make_node(
            "Conv", ["small", "weights"], ["heatmap"], kernel_shape=[1, 1]
        ),
    ]
    weights = helper.make_tensor(
        "weights", TensorProto.FLOAT, [points, 3, 1, 1], [1.0, 0.0, 0.0] * points
    )
    image = helper.make_tensor_value_info(
        "image", TensorProto.FLOAT, [3, 3, size, size]
    )
    heatmap = helper.make_tensor_value_info(
        "heatmap", TensorProto.FLOAT, [3, points, size // STRIDE, size // STRIDE]
    )
    graph = helper.make_graph(nodes, "example", [image], [heatmap], [weights])
    model = helper.make_model(
        graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=8
    )
    onnx.checker.check_model(model)
    data = model.SerializeToString()
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(data)
    return hashlib.sha256(data).hexdigest()
