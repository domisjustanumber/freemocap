import subprocess
import zipfile

import pytest
import yaml
from freemocap_plugin_kit import converter
from freemocap_plugin_kit.description import DescriptionError
from freemocap_plugin_kit.pack import pack
from freemocap_plugin_kit.results import MODEL_ID
from freemocap_plugin_kit.test_host import private_paths


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("My mouse", "my-mouse"),
        ("2 mice", "model-2-mice"),
        ("CON", "model-con"),
        ("мышь", "model"),
        ("a" * 39 + " b", "a" * 39),
        ("9" * 40, "model-" + "9" * 34),
    ],
)
def test_each_name_gives_a_valid_id(name, expected):
    assert converter.model_id(name) == expected
    assert MODEL_ID.fullmatch(f"{expected}-detector")


def test_point_names():
    assert converter.point_names([" left ear", "a / b"]) == ["left_ear", "a_b"]
    for names, text in ((["a", " "], "no name"), (["a b", "a_b"], "name a_b")):
        with pytest.raises(ValueError, match=text):
            converter.point_names(names)


def test_class_names():
    assert converter.class_names([None, " a b ", ""]) == [None, "a b", None]
    for names, text in ((["a", "a "], "name a"), (["", None], "No class")):
        with pytest.raises(ValueError, match=text):
            converter.class_names(names)


PIPELINE = {
    "pipeline_id": "body",
    "name": "Body",
    "source": {"name": "skellytracker", "version": "2.0.0"},
    "nodes": [
        {
            "id": "subject",
            "type": "onnx_model",
            "params": {
                "key": "yolox@x==1",
                "size": "m",
                "precision": "fp16",
                "max_instances": 1,
            },
        },
        {
            "id": "body",
            "type": "onnx_model",
            "params": {"key": "rtmpose@x", "size": "s"},
        },
    ],
}


class Host:
    def __init__(self, *choices, pipeline=PIPELINE):
        self.choices, self.pipeline, self.notices = list(choices), pipeline, []

    def list_models(self):
        return [
            {"key": "yolox@x", "roles": ["object_detector"]},
            {"key": "rtmpose@x", "roles": ["keypoint_detector"]},
        ]

    def list_pipelines(self):
        return [{"key": "body@x", "name": "Body"}]

    def get_pipeline(self, key):
        return self.pipeline

    def choose(self, title, options, description=""):
        assert self.choices[0] in options
        return self.choices.pop(0)

    def notice(self, text):
        self.notices.append(text)


def test_a_detector_takes_the_place_of_the_old_one():
    place = converter.ask_detector_place(Host("body@x", 2), [None, "ball", "player"])
    ours = converter.detector_pipeline(place, "lab", "goal", "Goal", "640x640")
    assert ours["nodes"][0]["params"] == {
        "key": "goal@lab==1.0.0",
        "size": "640x640",
        "max_instances": 1,
        "object_decode": {"keep_classes": ["player"]},
    }
    assert ours["nodes"][1] == PIPELINE["nodes"][1] and ours["pipeline_id"] == "goal"
    assert ours["name"] == "Goal"
    assert PIPELINE["nodes"][0]["params"]["key"] == "yolox@x==1"  # not changed


def test_a_detector_with_no_place_is_imported_alone():
    assert converter.ask_detector_place(Host(""), ["player"]) is None
    two = {**PIPELINE, "nodes": [PIPELINE["nodes"][0]] * 2}
    host = Host(pipeline=two)
    assert converter.ask_detector_place(host, ["player"]) is None and host.notices


def test_the_files_get_their_places(tmp_path):
    shared = [1, 2]
    sidecar = {
        "source": converter.source("lab"),
        "model_id": "goal",
        "a": shared,
        "b": shared,
    }
    files = converter.write_files(
        tmp_path, [sidecar], [{"pipeline_id": "goal"}], [{"name": "lab_goal"}]
    )
    assert {
        kind: [path.relative_to(tmp_path).as_posix() for path in paths]
        for kind, paths in files.items()
    } == {
        "models": ["lab/goal/goal.yaml"],
        "pipelines": ["pipelines/goal.pipeline.yaml"],
        "landmark_schemas": ["landmark_schemas/lab_goal.yaml"],
    }
    assert yaml.safe_load(files["models"][0].read_text("utf-8")) == sidecar
    assert b"&" not in files["models"][0].read_bytes()


NAME_TAKEN = """
from freemocap_plugin_kit import connect
screen = {"type": "object", "properties": {"name": {"type": "string"}}, "required": ["name"]}
with connect() as host:
    print("got", host.ask_name(screen, ("", "-detector"))["name"])
"""


def test_a_taken_name_shows_the_screen_again_with_the_reason(launch):
    script = {
        "answers": [{"name": "Old"}, {"name": "New"}],
        "taken_names": ["old-detector"],
    }
    launch(NAME_TAKEN, script)
    screens = [what for kind, what in launch.answers.shown if kind == "screen"]
    assert "got New" in launch.log
    assert [list(screen["errors"]) for screen in screens] == [[], ["name"]]


def test_a_file_with_a_private_path_is_found(tmp_path):
    (tmp_path / "good.onnx").write_bytes(b"weights")
    assert private_paths(tmp_path) == []
    path = str(tmp_path).replace("\\", "\\\\")
    (tmp_path / "bad.onnx").write_bytes(b"x" + path.encode() + b"/data.yaml")
    assert len(private_paths(tmp_path)) == 1


PROJECT = """
[project]
version = "0.1.0"
[tool.freemocap.plugin]
name = "lab"
title = "Lab"
type = "converter"
summary = "A test."
interface = "2.1.0-alpha.1"
module = "lab_plugin"
systems = ["windows-x86_64"]
writes = { sidecar = "2.0.0-alpha.2", pipeline = "2.0.0-alpha.3" }
[tool.freemocap.pack]
include = ["../LICENSE", "../shared/**/*.py"]
exclude = ["../shared/publish.py"]
"""


@pytest.fixture
def plugin(tmp_path):
    for path, text in {
        "LICENSE": "free",
        "shared/convert.py": "",
        "shared/publish.py": "",
        "plugin/pyproject.toml": PROJECT,
        "plugin/uv.lock": "",
        "plugin/tests/test_it.py": "",
        "plugin/lab_plugin/__init__.py": "",
        "plugin/lab_plugin/facts.json": "{}",
        "plugin/lab_plugin/__pycache__/old.pyc": "",
    }.items():
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text(text, encoding="utf-8")
    return tmp_path / "plugin"


def test_the_zip_has_only_what_an_install_needs(plugin, tmp_path):
    first, second = pack(plugin, tmp_path / "a"), pack(plugin, tmp_path / "b")
    assert first.name == "lab-plugin-0.1.0.zip"
    assert first.read_bytes() == second.read_bytes()
    assert zipfile.ZipFile(first).namelist() == [
        "LICENSE",
        "lab_plugin/__init__.py",
        "lab_plugin/facts.json",
        "pyproject.toml",
        "shared/convert.py",
        "uv.lock",
    ]


def test_a_file_that_is_not_in_git_does_not_go_out(plugin, tmp_path):
    def git(*command):
        subprocess.run(
            ["git", "-C", tmp_path, *command], check=True, capture_output=True
        )

    git("init")
    git("add", ".")
    pack(plugin, tmp_path / "out")
    (plugin / "lab_plugin/notes.py").write_text("", encoding="utf-8")
    with pytest.raises(DescriptionError, match="lab_plugin/notes.py"):
        pack(plugin, tmp_path / "out")


def test_a_zip_that_cannot_install_is_refused(plugin, tmp_path):
    (plugin / "uv.lock").write_text("source = { git = 'https://x' }", encoding="utf-8")
    with pytest.raises(DescriptionError, match="from git"):
        pack(plugin, tmp_path)
    (tmp_path / "LICENSE").unlink()
    with pytest.raises(DescriptionError, match="finds no file"):
        pack(plugin, tmp_path)
