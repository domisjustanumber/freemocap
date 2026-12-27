"""The downloads of SkellyTracker go to the data folder of the user, and the files of an installer stay beside the program."""
import sys

import pytest

from freemocap.core.tracking import tracking_folders


@pytest.fixture(autouse=True)
def variables(monkeypatch, tmp_path):
    from skellytracker.core.detectors.catalog import USER_ROOT_VARIABLE
    from skellytracker.core.downloads_folder import DOWNLOADS_VARIABLE
    from skellytracker.core.eps import store
    from skellytracker.core.model_spec import artifacts
    for name in (DOWNLOADS_VARIABLE, USER_ROOT_VARIABLE, artifacts.CACHE_VARIABLE, artifacts.BUNDLE_VARIABLE, store.STORE_VARIABLE, store.BUNDLE_VARIABLE):
        monkeypatch.setenv(name, "")  # restored at the end
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path / "data"))


def test_the_downloads_go_to_the_data_folder_with_one_folder_for_each_kind(tmp_path):
    from skellytracker.core.eps.store import store_root
    from skellytracker.core.model_spec.artifacts import bundled_root, download_root
    from skellytracker.core.pipelines.catalog import user_pipelines_folder
    tracking_folders.use_tracking_folders()
    folder = tmp_path / "data" / "downloads"
    assert (store_root(), download_root(), user_pipelines_folder()) == (folder / "execution_providers", folder / "models", folder / "pipelines")
    assert bundled_root() is None
    assert sorted(path.name for path in folder.iterdir()) == ["execution_providers", "models", "pipelines"]


def test_an_installer_with_files_gives_them_to_skellytracker_as_read_only_folders(tmp_path, monkeypatch):
    from skellytracker.core.eps.store import bundle_root
    from skellytracker.core.model_spec.artifacts import bundled_root
    models = tmp_path / "program" / "tracking_files" / "models"
    models.mkdir(parents=True)
    monkeypatch.setattr(sys, "executable", str(tmp_path / "program" / "freemocap"))
    tracking_folders.use_tracking_folders()
    assert bundled_root() is None  # a development run is no installer
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    tracking_folders.use_tracking_folders()
    assert bundled_root() == models and bundle_root() is None
