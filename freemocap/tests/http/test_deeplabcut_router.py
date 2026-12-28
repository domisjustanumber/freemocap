"""The import of a DeepLabCut project. SkellyTracker owns the converter and the import, so the tests of those are there."""
import pytest
from skellytracker.core.library import (
    DeepLabCutProject,
    LibraryError,
    ProjectExistsError,
)

PROJECT = {"folder": "C:/lab/openfield"}
IMPORT = {**PROJECT, "name": "Mouse", "size": [640, 480]}


def ended(window):
    window.downloads._thread.join(timeout=10)
    return window.client.get("/onnx/pipelines/download").json()


def test_a_project_shows_what_the_user_must_select_or_why_it_cannot_convert(
    window, monkeypatch
):
    monkeypatch.setattr(
        "skellytracker.core.library.inspect_project",
        lambda folder: DeepLabCutProject("openfield", ("a", "b"), None, ((640, 480),)),
    )
    assert window.client.post("/onnx/deeplabcut/project", json=PROJECT).json() == {
        "task": "openfield",
        "runs": ["a", "b"],
        "run": None,
        "video_sizes": [[640, 480]],
    }

    def refuse(folder):
        raise LibraryError("This folder has no config.yaml.")

    monkeypatch.setattr("skellytracker.core.library.inspect_project", refuse)
    answer = window.client.post("/onnx/deeplabcut/project", json=PROJECT)
    assert (answer.status_code, answer.json()["detail"]) == (
        409,
        "This folder has no config.yaml.",
    )


def test_an_import_gives_the_key_of_its_pipeline_and_the_menu_reads_the_pipelines_again(
    window, monkeypatch
):
    asked, read = [], []
    monkeypatch.setattr(
        "skellytracker.core.library.import_project",
        lambda *given, cancel, **more: asked.append((given, more))
        or "mouse@deeplabcut",
    )
    monkeypatch.setattr(window.downloads, "read_pipelines", lambda: read.append(True))
    answer = window.client.post("/onnx/deeplabcut/import", json=IMPORT)
    assert (answer.status_code, answer.json()["kind"], answer.json()["name"]) == (
        202,
        "deeplabcut_import",
        "Mouse",
    )
    result = ended(window)
    assert (result["state"], result["name"], read) == (
        "done",
        "mouse@deeplabcut",
        [True],
    )
    assert asked == [
        (
            (PROJECT["folder"], "Mouse"),
            {"run": None, "size": (640, 480), "replace": False},
        )
    ]


def test_an_import_replaces_only_when_the_user_says_so_and_nothing_tracks(
    window, monkeypatch
):
    def taken(name):
        raise ProjectExistsError(f"{name} is on this computer already.")

    monkeypatch.setattr("skellytracker.core.library.check_new_name", taken)
    monkeypatch.setattr(
        "skellytracker.core.library.import_project", lambda *_, **__: "mouse@deeplabcut"
    )
    answer = window.client.post("/onnx/deeplabcut/import", json=IMPORT)
    assert (answer.status_code, answer.json()["detail"]) == (
        409,
        "Mouse is on this computer already.",
    )
    window.runs.append({"pipeline_id": "live"})
    answer = window.client.post(
        "/onnx/deeplabcut/import", json={**IMPORT, "replace": True}
    )
    assert (answer.status_code, answer.json()["detail"]) == (
        409,
        "Stop tracking first, then import it again.",
    )
    window.runs.clear()
    assert (
        window.client.post(
            "/onnx/deeplabcut/import", json={**IMPORT, "replace": True}
        ).status_code
        == 202
    )
    assert ended(window)["state"] == "done"


@pytest.mark.parametrize(
    "fails, state, error",
    [
        (None, "done", None),
        ("cancel", "cancelled", None),
        ("The disk is full.", "failed", "The disk is full."),
    ],
)
def test_the_converter_downloads_as_a_job(window, monkeypatch, fails, state, error):
    from skellytracker.core.library import CancelledError

    def install(*, progress, cancel):
        progress("install")
        if fails:
            raise CancelledError("converter") if fails == "cancel" else LibraryError(
                fails
            )

    monkeypatch.setattr("skellytracker.core.library.install_converter", install)
    assert window.client.post("/onnx/deeplabcut/converter").status_code == 202
    result = ended(window)
    assert (result["kind"], result["phase"], result["state"], result["error"]) == (
        "deeplabcut_converter",
        "install",
        state,
        error,
    )


def test_the_list_shows_the_converter_and_a_removal_needs_it(window):
    converter = window.client.get("/onnx/library").json()["library"][
        "deeplabcut_converter"
    ]
    assert (
        converter["installed"] is False
        and converter["download_bytes"] > 0
        and converter["disk_bytes"] > 0
    )
    answer = window.client.post(
        "/onnx/library/remove", json={"deeplabcut_converter": True}
    )
    assert (answer.status_code, answer.json()["detail"]) == (
        409,
        "The DeepLabCut converter is not on this computer.",
    )
