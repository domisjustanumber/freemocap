from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient


@pytest.fixture
def window(monkeypatch, tmp_path):
    """The routes with an empty downloads folder. `window.runs` is what tracks now."""
    from freemocap.api.http.onnx.library_router import library_router
    from freemocap.api.http.onnx.pipeline_setup_router import pipeline_setup_router
    from freemocap.api.http.plugins.plugins_router import plugins_router
    from freemocap.app import freemocap_application
    from freemocap.core.plugins import plugin_store
    from freemocap.core.plugins.plugin_launch import PluginLaunches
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
    monkeypatch.setattr(
        plugin_store, "_get", lambda address: b'{"updated": "", "plugins": []}'
    )
    # The list of the release has the published plugins, and a test counts its own.
    no_plugins = tmp_path / "release_list.json"
    no_plugins.write_text('{"updated": "", "plugins": []}', encoding="utf-8")
    monkeypatch.setattr(plugin_store, "RELEASE_LIST", no_plugins)
    runs, downloads, launches = [], TrackingDownloads(), PluginLaunches()
    monkeypatch.setattr(
        freemocap_application,
        "get_freemocap_app",
        lambda: SimpleNamespace(
            inference_service=SimpleNamespace(run_models=lambda: runs),
            posthoc_pipeline_manager=SimpleNamespace(pipelines={}),
            tracking_downloads=downloads,
            plugin_launches=launches,
        ),
    )
    app = FastAPI()
    app.include_router(pipeline_setup_router)
    app.include_router(library_router)
    app.include_router(plugins_router)
    yield SimpleNamespace(
        client=TestClient(app),
        runs=runs,
        downloads=downloads,
        launches=launches,
        folder=tmp_path / "data" / "downloads",
    )
    launches.close()
