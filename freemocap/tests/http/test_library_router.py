"""The routes of the "Tracking downloads" window. SkellyTracker owns the list and the rules of a removal, so the tests of those are there."""
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

STANDARD = "yolox-rtmw-wholebody@skellytracker"
HIGH_RES = "yolox-rtmw-wholebody-high-res@skellytracker"


@pytest.fixture
def window(monkeypatch, tmp_path):
    """The routes with an empty downloads folder. `window.runs` is what tracks now."""
    from freemocap.api.http.onnx.library_router import library_router
    from freemocap.api.http.onnx.pipeline_setup_router import pipeline_setup_router
    from freemocap.app import freemocap_application
    from freemocap.core.tracking.tracking_downloads import TrackingDownloads
    from freemocap.core.tracking.tracking_folders import use_tracking_folders
    from skellytracker.core.detectors import mediapipe_files
    from skellytracker.core.detectors.catalog import USER_ROOT_VARIABLE
    from skellytracker.core.downloads_folder import DOWNLOADS_VARIABLE
    from skellytracker.core.eps import store
    from skellytracker.core.model_spec import artifacts

    for name in (
        DOWNLOADS_VARIABLE,
        USER_ROOT_VARIABLE,
        artifacts.CACHE_VARIABLE,
        artifacts.BUNDLE_VARIABLE,
        store.STORE_VARIABLE,
        store.BUNDLE_VARIABLE,
    ):
        monkeypatch.setenv(name, "")
    monkeypatch.setattr(mediapipe_files, "CACHE_DIR", tmp_path / "mediapipe")
    monkeypatch.setattr(
        artifacts, "default_hash_cache_path", lambda: tmp_path / "hash-cache.json"
    )
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path / "data"))
    use_tracking_folders()
    runs, downloads = [], TrackingDownloads()
    monkeypatch.setattr(
        freemocap_application,
        "get_freemocap_app",
        lambda: SimpleNamespace(
            inference_service=SimpleNamespace(run_models=lambda: runs),
            posthoc_pipeline_manager=SimpleNamespace(pipelines={}),
            tracking_downloads=downloads,
        ),
    )
    app = FastAPI()
    app.include_router(pipeline_setup_router)
    app.include_router(library_router)
    return SimpleNamespace(
        client=TestClient(app),
        runs=runs,
        downloads=downloads,
        folder=tmp_path / "data" / "downloads",
    )


def test_the_list_has_each_pipeline_with_its_files_and_licenses(window):
    body = window.client.get("/onnx/library").json()
    assert body["folder"] == str(window.folder) and body["download"] is None
    library = body["library"]
    files = {file["id"]: file for model in library["models"] for file in model["files"]}
    standard = next(item for item in library["pipelines"] if item["key"] == STANDARD)
    assert not standard["ready"] and all(
        files[name]["bytes"] > 0 and files[name]["place"] is None
        for name in standard["files"]
    )
    assert (
        {"commercial_use", "training"} <= standard.keys()
        and library["execution_providers"]
        and library["online"] is True
    )


def test_the_files_of_one_model_download_alone_and_the_job_names_them(
    window, monkeypatch
):
    files = [
        file["id"]
        for file in window.client.get("/onnx/library").json()["library"]["models"][0][
            "files"
        ]
    ]
    monkeypatch.setattr(
        "skellytracker.core.detectors.download_models", lambda plan, **_: None
    )
    answer = window.client.post(
        "/onnx/pipelines/download/model_files", json={"files": files[:1]}
    )
    assert (answer.status_code, answer.json()["files"]) == (202, files[:1])
    window.downloads._thread.join(10)
    unknown = window.client.post(
        "/onnx/pipelines/download/model_files", json={"files": ["none"]}
    )
    assert (unknown.status_code, unknown.json()["detail"]) == (
        409,
        "none is not in the list any more.",
    )


@pytest.mark.parametrize(
    "route, body",
    [
        ("remove", {"pipeline": STANDARD}),
        ("remove", {"files": []}),
        ("remove", {"execution_provider": "cuda"}),
        ("remove_all", None),
    ],
)
def test_nothing_goes_while_tracking_or_a_download_runs(window, route, body):
    from freemocap.core.tracking.tracking_downloads import DownloadJob

    window.runs.append({"pipeline_id": "live"})
    answer = window.client.post(f"/onnx/library/{route}", json=body)
    assert (answer.status_code, answer.json()["detail"]) == (
        409,
        "Stop tracking first, then remove it.",
    )
    window.runs.clear()
    window.downloads.job = DownloadJob("model_files", STANDARD)
    answer = window.client.post(f"/onnx/library/{route}", json=body)
    assert (answer.status_code, answer.json()["detail"]) == (
        409,
        "A download is running. Try again when it ends.",
    )


def test_a_removal_deletes_the_files_of_the_pipeline_and_the_list_shows_it(
    window, monkeypatch
):
    from skellytracker.core.detectors import catalog
    from skellytracker.core.detectors.download_record import record_download
    from skellytracker.core.library import read_library

    monkeypatch.setattr(
        catalog, "check_artifact_hash", lambda *_: None
    )  # the small files do not have the hash of the sidecar
    library = read_library()
    standard = next(item for item in library.pipelines if item.key == STANDARD)
    paths = [
        file.path
        for model in library.models
        for file in model.files
        if file.id in standard.files
    ]
    for path in paths:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"model")
        record_download(path)
    result = window.client.post(
        "/onnx/library/remove", json={"pipeline": STANDARD}
    ).json()
    assert (
        sorted(result["removed"]) == sorted(path.name for path in paths)
        and result["freed_bytes"] == 5 * len(paths)
        and result["failed"] == []
    )
    assert not any(path.exists() for path in paths)
    assert next(row for row in window.downloads.pipelines if row["key"] == STANDARD)[
        "needs_download"
    ]


def test_a_removal_needs_exactly_one_thing(window):
    for body in ({}, {"pipeline": STANDARD, "files": []}):
        assert window.client.post("/onnx/library/remove", json=body).status_code == 422
    answer = window.client.post(
        "/onnx/library/remove", json={"execution_provider": "cpu"}
    )
    assert (answer.status_code, answer.json()["detail"]) == (
        409,
        "CPU is not a download, so it stays.",
    )
    assert window.client.post("/onnx/library/remove_all").json() == {
        "removed": [],
        "freed_bytes": 0,
        "failed": [],
    }


def test_the_user_adds_labels_stops_and_forgets_a_repository(window):
    client = window.client

    def sources():
        return {
            item["name"]: item
            for item in client.get("/onnx/library").json()["library"]["sources"]
        }

    assert sources() == {}  # the repositories of FreeMoCap do not show
    assert (
        client.post(
            "/onnx/library/sources",
            json={"address": "https://huggingface.co/lab/mocap", "experimental": True},
        ).status_code
        == 204
    )
    ((name, added),) = sources().items()
    assert (
        added["experimental"]
        and added["enabled"]
        and (window.folder / "sources.yaml").is_file()
    )
    assert (
        client.patch(
            f"/onnx/library/sources/{name}", json={"enabled": False}
        ).status_code
        == 204
    )
    assert not sources()[name]["enabled"] and sources()[name]["experimental"]
    assert (
        client.post(
            "/onnx/library/sources", json={"address": "https://example.com/x"}
        ).status_code
        == 409
    )
    assert (
        client.patch("/onnx/library/sources/prod", json={"enabled": False}).status_code
        == 409
    )
    assert (
        client.delete(f"/onnx/library/sources/{name}").status_code == 204
        and sources() == {}
    )
    assert (
        client.put("/onnx/library/online", json={"enabled": False}).status_code == 204
    )
    assert client.get("/onnx/library").json()["library"]["online"] is False


def test_a_check_says_why_a_repository_did_not_answer(window, monkeypatch):
    asked = []

    def refresh(**wanted):
        asked.append(wanted)
        return "lab did not answer"

    monkeypatch.setattr("skellytracker.core.pipelines.refresh_pipeline_offers", refresh)
    assert window.client.post("/onnx/library/check").json() == {
        "error": "lab did not answer"
    }
    assert asked == [{"wanted": None, "force": True}]


def test_a_pipeline_can_start_with_the_files_of_the_precision_that_it_runs(
    window, monkeypatch
):
    from freemocap.core.tracking import tracking_downloads

    asked = []
    monkeypatch.setattr(
        tracking_downloads, "can_start", lambda *choice: asked.append(choice) or True
    )
    choice = {"pipeline": STANDARD, "execution_provider": "cpu", "precision": "fp32"}
    monkeypatch.setattr(window.downloads, "find", lambda _: None)
    assert (
        window.client.get("/onnx/pipelines/setup", params=choice).json()[
            "missing_files"
        ]
        == []
    )
    assert asked == [(STANDARD, "cpu", None, "fp32")]
    monkeypatch.setattr(tracking_downloads, "can_start", lambda *_: False)
    assert (
        len(
            window.client.get("/onnx/pipelines/setup", params=choice).json()[
                "missing_files"
            ]
        )
        > 2
    )  # a download gets each precision
