"""The Plugins tab with the example plugin. Its Python is the one of the tests, because SkellyTracker tests the environment itself."""
import hashlib
import json
import shutil
import sys
import threading
import time
import zipfile
from pathlib import Path

import pytest

EXAMPLE = (
    Path(__file__).parents[3] / "packages/freemocap-plugin-kit/examples/example-plugin"
)
SOURCE = shutil.ignore_patterns("__pycache__", ".venv", "demo-project", "answers.json")


@pytest.fixture
def plugins(window, monkeypatch, tmp_path):
    """`window` with an environment that a test can count and break. `window.project` is a project of the user."""
    window.installs, window.broken = [], None

    def make(folder, *, cancel=None):
        window.installs.append(folder)
        if window.broken:
            raise window.broken

    monkeypatch.setattr("skellytracker.core.library.make_environment", make)
    monkeypatch.setattr(
        "skellytracker.core.library.environment_python",
        lambda folder: Path(sys.executable),
    )
    window.project = tmp_path / "project"
    window.project.mkdir()
    (window.project / "points.txt").write_text("nose\ntail\n", encoding="utf-8")
    return window


def copy_by_hand(window) -> Path:
    return Path(
        shutil.copytree(EXAMPLE, window.folder / "plugins/example", ignore=SOURCE)
    )


def store(window, version="0.1.0", source="prod") -> None:
    """A source with the example, as a folder on the computer."""
    from freemocap.core.plugins.plugin_store import refresh_lists

    place = window.plugin_source(source)
    place.mkdir(exist_ok=True)
    folder = window.folder.parent / f"{source}-{version}"
    shutil.copytree(EXAMPLE, folder, ignore=SOURCE)
    project = folder / "pyproject.toml"
    project.write_bytes(
        project.read_bytes().replace(
            b'version = "0.1.0"', f'version = "{version}"'.encode(), 1
        )
    )
    files = {
        path.relative_to(folder).as_posix(): path
        for path in folder.rglob("*")
        if path.is_file()
    }
    archive = place / f"example-{version}.zip"
    with zipfile.ZipFile(archive, "w") as opened:
        for name, path in files.items():
            opened.write(path, name)
    entry = {
        "name": "example",
        "title": "Example",
        "type": "converter",
        "summary": "A test.",
        "author": "FreeMoCap",
        "version": version,
        "interface": "2.1.0-alpha.1",
        "systems": ["windows-x86_64", "macos-arm64", "linux-x86_64"],
        "download_bytes": 3,
        "installed_bytes": 4,
        "archive": archive.name,
        "sha256": hashlib.sha256(archive.read_bytes()).hexdigest(),
        "files": {
            name: hashlib.sha256(path.read_bytes()).hexdigest()
            for name, path in files.items()
        },
    }
    listed = {"updated": "", "plugins": [entry, {"name": "../bad"}]}
    (place / "plugins.json").write_text(json.dumps(listed), encoding="utf-8")
    assert refresh_lists() is None


def example(window) -> dict:
    (plugin,) = window.client.get("/plugins").json()["plugins"]
    return plugin


def install(window) -> dict:
    answer = window.client.post("/plugins/install", json={"name": "example"})
    assert answer.status_code == 202, answer.text
    window.downloads._thread.join(timeout=20)
    return window.client.get("/plugins").json()["download"]


def launch(window, **more):
    return window.client.post("/plugins/launch", json={"name": "example", **more})


def until(window, ready) -> dict:
    end = time.monotonic() + 30
    while time.monotonic() < end:
        state = window.client.get("/plugins").json()["launch"]
        if ready(state):
            return state
        time.sleep(0.02)
    raise AssertionError(state)


def answer(window, answers: dict) -> None:
    screen = until(
        window, lambda state: state["screen"] or state["state"] != "running"
    )["screen"]
    assert screen is not None
    assert (
        window.client.post(
            "/plugins/launch/answer",
            json={"screen": screen["number"], "answers": answers},
        ).status_code
        == 204
    )


def import_model(window, name="My mouse", *, allowed=True) -> dict:
    assert launch(window, allowed=allowed).status_code == 202
    answer(window, {"folder": str(window.project)})
    answer(window, {"name": name, "size": 256, "license": "MIT"})
    return until(window, lambda state: state["screen"] or state["state"] != "running")


def user_files(window) -> list:
    """The models and pipelines, without the work folder of a plugin that runs."""
    found = (
        path
        for path in window.folder.rglob("*")
        if path.suffix in (".onnx", ".yaml") and "plugin_work-" not in str(path)
    )
    return sorted((path, path.read_bytes()) for path in found)


def test_a_copied_plugin_installs_asks_once_and_brings_a_model_in(plugins):
    copy_by_hand(plugins)
    plugin = example(plugins)
    assert (
        plugin["origin"],
        plugin["ready"],
        plugin["ask_first"],
        plugin["version"],
    ) == ("by_hand", False, True, "0.1.0")
    assert launch(plugins, allowed=True).json()["detail"] == "Install Example first."
    assert install(plugins)["state"] == "done"
    assert example(plugins)["ready"]
    refused = launch(plugins)
    assert (refused.status_code, refused.json()["detail"]) == (
        409,
        "Example is not from FreeMoCap. Allow it first.",
    )

    ended = import_model(plugins)
    assert (ended["state"], ended["message"], ended["keys"]) == (
        "imported",
        "",
        ["my-mouse@example", "my-mouse@example"],
    )
    assert "my-mouse@example" in [offer["key"] for offer in plugins.downloads.pipelines]
    library = plugins.client.get("/onnx/library").json()["library"]
    assert next(
        item for item in library["pipelines"] if item["key"] == "my-mouse@example"
    )["ready"]
    assert not list(plugins.folder.glob("plugin_work-*"))
    assert not example(plugins)["ask_first"]

    file = plugins.folder / "plugins/example/example_plugin/convert.py"
    file.write_text(
        file.read_text(encoding="utf-8") + "\n# changed\n", encoding="utf-8"
    )
    assert example(plugins)["ask_first"]


def test_an_answer_that_does_not_fit_shows_the_screen_again_and_a_late_answer_is_refused(
    plugins,
):
    copy_by_hand(plugins)
    install(plugins)
    launch(plugins, allowed=True)
    first = until(plugins, lambda state: state["screen"])["screen"]
    assert first["form"]["properties"]["folder"]["format"] == "directory-path"
    answer(plugins, {"folder": str(plugins.folder)})
    again = until(
        plugins,
        lambda state: state["screen"] and state["screen"]["number"] != first["number"],
    )["screen"]
    assert "no file points.txt" in again["errors"]["folder"] and again["values"][
        "folder"
    ] == str(plugins.folder)
    late = plugins.client.post(
        "/plugins/launch/answer", json={"screen": first["number"], "answers": {}}
    )
    assert late.status_code == 409


def test_a_replace_asks_first_and_waits_until_tracking_stops(plugins):
    copy_by_hand(plugins)
    install(plugins)
    import_model(plugins)
    before = user_files(plugins)
    (plugins.project / "points.txt").write_text("ear\n", encoding="utf-8")

    question = import_model(plugins)["screen"]
    assert (
        question["form"]["title"] == "Replace the old import?"
        and "my-mouse is on this computer already" in question["form"]["description"]
    )
    answer(plugins, {"replace": False})
    until(
        plugins,
        lambda state: state["screen"]
        and state["screen"]["errors"]
        == {"name": "Another model has this name. Give another name."},
    )
    assert user_files(plugins) == before

    plugins.runs.append("a run")
    answer(plugins, {"name": "My mouse", "size": 256, "license": "MIT"})
    answer(plugins, {"replace": True})
    until(plugins, lambda state: state["text"] == "Stop tracking to finish the import")
    assert user_files(plugins) == before
    plugins.runs.clear()
    assert (
        until(plugins, lambda state: state["state"] != "running")["state"] == "imported"
    )
    assert user_files(plugins) != before


def test_a_cancel_and_a_refused_import_change_no_file_of_the_user(plugins):
    folder = copy_by_hand(plugins)
    install(plugins)
    launch(plugins, allowed=True)
    until(plugins, lambda state: state["screen"])
    assert (
        launch(plugins).json()["detail"]
        == "Another plugin is running. Start this one when it ends."
    )
    assert (
        "is running"
        in plugins.client.post("/plugins/remove", json={"name": "example"}).json()[
            "detail"
        ]
    )
    assert plugins.client.post("/plugins/launch/cancel").json()["state"] == "cancelling"
    assert (
        until(plugins, lambda state: state["state"] != "cancelling")["state"]
        == "cancelled"
    )
    assert user_files(plugins) == []

    describe = folder / "example_plugin/describe.py"
    describe.write_text(
        describe.read_text(encoding="utf-8")
        + "\n_right = describe\n\n\ndef describe(work_folder, project, name, size, onnx_name, sha256, license):\n"
        "    return _right(work_folder, project, name, size, onnx_name, '0' * 64, license)\n",
        encoding="utf-8",
    )
    ended = import_model(plugins)
    assert ended["state"] == "failed" and ended["message"].startswith(
        "FreeMoCap refused the import."
    )
    assert user_files(plugins) == []


def test_a_plugin_of_the_store_is_official_and_an_update_that_fails_keeps_the_old_version(
    plugins,
):
    store(plugins)
    offer = example(plugins)
    assert (
        offer["origin"],
        offer["ready"],
        offer["download_bytes"],
        offer["problem"],
    ) == (None, False, 3, None)
    assert install(plugins)["state"] == "done"
    plugin = example(plugins)
    assert (
        plugin["origin"],
        plugin["ready"],
        plugin["ask_first"],
        plugin["update"],
    ) == ("official", True, False, None)

    store(plugins, "0.2.0")
    assert example(plugins)["update"] == "0.2.0"
    plugins.broken = RuntimeError("no network")
    assert install(plugins)["error"] == "no network"
    assert (example(plugins)["version"], example(plugins)["ready"]) == ("0.1.0", True)
    plugins.broken = None
    assert install(plugins)["state"] == "done"
    assert (
        example(plugins)["version"],
        example(plugins)["origin"],
        example(plugins)["update"],
    ) == ("0.2.0", "official", None)
    assert [path.name for path in (plugins.folder / "plugins").iterdir()] == ["example"]


def test_a_copied_plugin_with_the_files_of_the_store_is_marked_but_never_calls_itself_official(
    plugins,
):
    store(plugins)
    folder = copy_by_hand(plugins)
    assert (example(plugins)["origin"], example(plugins)["ask_first"]) == (
        "official_by_hand",
        True,
    )
    (folder / "plugin_records.json").write_text(
        json.dumps({"example": {"files": "any", "downloaded": True}}), encoding="utf-8"
    )
    assert example(plugins)["origin"] == "by_hand"


def test_the_source_gives_the_label_and_a_published_plugin_wins(plugins):
    store(plugins, "0.2.0", "experimental")
    offer = example(plugins)
    assert (offer["version"], offer["experimental"], offer["source"]) == (
        "0.2.0",
        True,
        None,
    )
    install(plugins)
    plugin = example(plugins)
    assert (plugin["origin"], plugin["experimental"], plugin["ask_first"]) == (
        "official",
        True,
        False,
    )
    # An experimental plugin keeps its own updates. The published one wins only when nothing is installed.
    store(plugins)
    assert example(plugins)["update"] is None
    # It left the experimental list, so its updates come from the published one.
    listed = plugins.plugin_source("experimental") / "plugins.json"
    listed.write_text('{"updated": "", "plugins": []}', encoding="utf-8")
    plugins.client.post("/onnx/library/check")
    moved = example(plugins)
    assert (moved["update"], moved["experimental"]) == ("0.1.0", False)
    plugins.client.post("/plugins/remove", json={"name": "example"})
    store_again = example(plugins)
    assert (store_again["version"], store_again["experimental"]) == ("0.1.0", False)


def test_a_plugin_of_a_source_of_the_user_asks_first_and_never_replaces_one_of_freemocap(
    plugins,
):
    client, lab = plugins.client, plugins.plugin_source("lab")
    lab.mkdir()
    more = {"address": str(lab), "experimental": True}
    assert client.post("/plugins/sources", json=more).status_code == 204
    assert (
        "in the list already"
        in client.post("/plugins/sources", json=more).json()["detail"]
    )
    (source,) = client.get("/plugins").json()["sources"]
    assert (source["address"], source["experimental"], source["enabled"]) == (
        str(lab),
        True,
        True,
    )
    store(plugins, source="lab")
    offer = example(plugins)
    assert (offer["source"], offer["experimental"], offer["origin"]) == (
        str(lab),
        True,
        None,
    )
    assert install(plugins)["state"] == "done"
    plugin = example(plugins)
    assert (plugin["origin"], plugin["source"], plugin["ask_first"]) == (
        "source",
        str(lab),
        True,
    )
    assert launch(plugins).status_code == 409
    assert import_model(plugins)["state"] == "imported"
    plugin = example(plugins)
    assert (plugin["origin"], plugin["ask_first"]) == ("source", False)

    # A plugin of the project with the same name gives no update to it, and the other way round.
    store(plugins, "0.3.0")
    assert example(plugins)["update"] is None
    store(plugins, "0.2.0", "lab")
    assert example(plugins)["update"] == "0.2.0"
    assert install(plugins)["state"] == "done"
    plugin = example(plugins)
    assert (plugin["version"], plugin["origin"], plugin["ask_first"]) == (
        "0.2.0",
        "source",
        True,
    )

    address = f"/plugins/sources/{source['name']}"
    assert client.patch(address, json={"experimental": False}).status_code == 204
    assert not example(plugins)["experimental"]
    assert client.delete(address).status_code == 204
    assert client.delete(address).status_code == 409
    listed = client.get("/plugins").json()
    assert listed["sources"] == [] and listed["plugins"][0]["origin"] == "source"
    client.post("/plugins/remove", json={"name": "example"})
    assert example(plugins)["version"] == "0.3.0"


def test_a_source_that_is_off_offers_nothing(plugins):
    lab = plugins.plugin_source("lab")
    lab.mkdir()
    plugins.client.post("/plugins/sources", json={"address": str(lab)})
    store(plugins, source="lab")
    (source,) = plugins.client.get("/plugins").json()["sources"]
    off = {"enabled": False}
    plugins.client.patch(f"/plugins/sources/{source['name']}", json=off)
    assert plugins.client.get("/plugins").json()["plugins"] == []


def test_a_wrong_archive_is_refused(plugins):
    store(plugins)
    (plugins.plugin_source("prod") / "example-0.1.0.zip").write_bytes(b"another file")
    assert (
        install(plugins)["error"]
        == "The file of the plugin Example is not the file of its list."
    )
    assert (
        example(plugins)["origin"] is None
        and list((plugins.folder / "plugins").iterdir()) == []
    )


def test_a_folder_that_is_no_plugin_and_a_plugin_for_another_version_show_why(plugins):
    folder = copy_by_hand(plugins)
    project = folder / "pyproject.toml"
    text = project.read_text(encoding="utf-8")
    project.write_text(
        text.replace('interface = "2.1.0-alpha.1"', 'interface = "9.0.0"'),
        encoding="utf-8",
    )
    assert (
        "needs the plugin interface of FreeMoCap 9.0.0" in example(plugins)["problem"]
    )
    assert (
        plugins.client.post("/plugins/install", json={"name": "example"}).status_code
        == 409
    )
    project.write_text("", encoding="utf-8")
    assert "has no table" in example(plugins)["problem"]


def test_a_plugin_can_use_a_model_that_the_user_imported_before(plugins):
    from freemocap.core.plugins.plugin_launch import _Answers

    copy_by_hand(plugins)
    install(plugins)
    assert import_model(plugins)["state"] == "imported"
    answers = _Answers(
        plugins.launches, "other", threading.Event(), lambda: None, lambda: False
    )
    keys = {model["key"]: model for model in answers.models()}
    assert keys["my-mouse@example==1.0.0"]["roles"] == ["keypoint_detector"]
    assert (
        "yolox-person@openmmlab-exporter" in keys
    )  # not downloaded, and good for a pipeline
    pipeline = answers.pipeline("my-mouse@example") | {
        "pipeline_id": "second",
        "source": {"name": "other", "version": "1.0.0"},
    }
    for key in keys:
        if key.startswith("my-mouse"):
            pipeline["nodes"][0]["params"]["key"] = key
    person = {
        "id": "person",
        "type": "onnx_model",
        "inputs": {"image": "frame.image"},
        "params": {"key": "yolox-person@openmmlab-exporter", "size": "m"},
    }
    pipeline["nodes"].insert(0, person)
    assert answers.pipeline_problems(pipeline) == []


def test_a_removal_keeps_the_models_and_asks_for_the_data(plugins):
    copy_by_hand(plugins)
    install(plugins)
    import_model(plugins)
    models = user_files(plugins)
    data = plugins.folder / "plugin_data/example"
    assert data.is_dir()
    assert (
        plugins.client.post("/plugins/remove", json={"name": "example"}).status_code
        == 204
    )
    assert (
        plugins.client.get("/plugins").json()["plugins"] == []
        and data.is_dir()
        and user_files(plugins) == models
    )
    copy_by_hand(plugins)
    assert example(plugins)["has_data"] and example(plugins)["ask_first"]
    assert (
        plugins.client.post(
            "/plugins/remove", json={"name": "example", "with_data": True}
        ).status_code
        == 204
    )
    assert not data.exists() and user_files(plugins) == models
