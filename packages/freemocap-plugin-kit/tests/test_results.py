import hashlib

import pytest
import yaml
from freemocap_plugin_kit.results import result_problems

MODEL, PIPELINE, SCHEMA = (
    "lab/mouse/mouse.yaml",
    "pipelines/mouse.pipeline.yaml",
    "landmark_schemas/lab_mouse.yaml",
)
FILES = {"models": [MODEL], "pipelines": [PIPELINE], "landmark_schemas": [SCHEMA]}
ONNX = b"model"


def sidecar(filename="mouse.onnx", sha256=hashlib.sha256(ONNX).hexdigest(), **changes):
    artifacts = {"fp32": {"filename": filename, "sha256": sha256}}
    return {
        "model_id": "mouse",
        "source": {"name": "lab"},
        "sizes": {"m": {"onnx": {"precision_artifacts": artifacts}}},
        **changes,
    }


@pytest.fixture
def write(tmp_path):
    """A result with no problem, and a function that changes one of its files."""

    def change(path, content):
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(yaml.safe_dump(content), encoding="utf-8")

    change(MODEL, sidecar())
    change(PIPELINE, {"pipeline_id": "mouse", "source": {"name": "lab"}})
    change(SCHEMA, {"name": "lab_mouse"})
    (tmp_path / "lab/mouse/mouse.onnx").write_bytes(ONNX)
    (tmp_path / "other.onnx").write_bytes(ONNX)
    return change


def test_a_good_result_has_no_problem(write, tmp_path):
    assert result_problems(tmp_path, FILES, "lab") == []


@pytest.mark.parametrize(
    ("path", "content", "text"),
    [
        (
            MODEL,
            sidecar(source={"name": "skellytracker"}),
            "must be the name of the plugin",
        ),
        (MODEL, sidecar(source="lab"), "must be the name of the plugin"),
        (MODEL, sidecar(model_id="rat"), "must be at lab/rat/rat.yaml"),
        (MODEL, sidecar(model_id="../mouse"), "`model_id` needs"),
        (MODEL, sidecar(model_id="con"), "Windows keeps"),
        (MODEL, sidecar(sizes={}), "has no `sizes`"),
        (MODEL, sidecar(sizes={"m": {"onnx": None}}), "names no ONNX file"),
        (MODEL, sidecar(sha256="0" * 64), "another SHA-256"),
        (MODEL, sidecar(filename="../../other.onnx"), "is not beside the sidecar"),
        (MODEL, ["a"], "not a YAML mapping"),
        (
            PIPELINE,
            {"pipeline_id": "mouse", "source": {"name": "user"}},
            "must be the name of the plugin",
        ),
        (SCHEMA, {"name": "coco_17"}, "must start with lab_"),
    ],
)
def test_a_wrong_result_is_refused(write, tmp_path, path, content, text):
    write(path, content)
    problems = result_problems(tmp_path, FILES, "lab")
    assert len(problems) == 1 and problems[0].startswith(path) and text in problems[0]


def test_a_path_outside_the_work_folder_is_refused(write, tmp_path):
    assert (
        "is not in the work folder"
        in result_problems(
            tmp_path / "lab",
            {"models": ["../other.yaml"], "pipelines": [], "landmark_schemas": []},
            "lab",
        )[0]
    )
