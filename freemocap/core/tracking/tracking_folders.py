"""Where SkellyTracker keeps the models, pipelines and execution providers of FreeMoCap."""
import logging
import sys
from pathlib import Path

from freemocap.system.default_paths import get_default_freemocap_base_folder_path

logger = logging.getLogger(__name__)

DOWNLOADS_FOLDER_NAME = "downloads"
BUNDLED_FOLDER_NAME = "tracking_files"
"""The read-only files of an offline installer, beside the program of the server: `execution_providers/` and `models/`."""


def tracking_downloads_folder() -> Path:
    """`downloads/` of the data folder of the user, so it moves with the "Data folder" setting."""
    return Path(get_default_freemocap_base_folder_path()) / DOWNLOADS_FOLDER_NAME


def bundled_folder() -> Path | None:
    folder = Path(sys.executable).parent / BUNDLED_FOLDER_NAME
    return folder if getattr(sys, "frozen", False) and folder.is_dir() else None


def use_tracking_folders() -> None:
    """Give SkellyTracker the folders of FreeMoCap. It runs before the server reads a pipeline or starts another process."""
    from skellytracker.core.downloads_folder import use_downloads_folder
    from skellytracker.core.eps import use_bundled_resources
    from skellytracker.core.eps.store import store_root
    from skellytracker.core.model_spec.artifacts import download_root
    from skellytracker.core.pipelines.catalog import user_pipelines_folder

    use_downloads_folder(tracking_downloads_folder())
    for folder in (store_root(), download_root(), user_pipelines_folder()):
        folder.mkdir(parents=True, exist_ok=True)  # the user can open them, and put own files there
    if (bundled := bundled_folder()) is not None:
        providers, models = bundled / "execution_providers", bundled / "models"
        use_bundled_resources(providers if providers.is_dir() else None, models if models.is_dir() else None)
        logger.info("Using the tracking files of the installer in %s", bundled)
