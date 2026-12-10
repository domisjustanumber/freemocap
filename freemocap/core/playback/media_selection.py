"""Recording video discovery shared by inventory and streaming consumers."""

from enum import StrEnum
from pathlib import Path

from freemocap.core.recording.run_output_path import run_output_path
from freemocap.system.default_paths import ANNOTATED_VIDEOS_FOLDER_NAME, SYNCHRONIZED_VIDEOS_FOLDER_NAME

VIDEO_EXTENSIONS = {".mp4", ".avi", ".mov", ".mkv", ".webm"}


class PlaybackVideoSource(StrEnum):
    SYNCHRONIZED = "synchronized"
    ANNOTATED = "annotated"


def video_source_folder(*, recording: Path, source: PlaybackVideoSource) -> Path:
    folder = recording / (ANNOTATED_VIDEOS_FOLDER_NAME if source == PlaybackVideoSource.ANNOTATED
                          else SYNCHRONIZED_VIDEOS_FOLDER_NAME)
    if source == PlaybackVideoSource.SYNCHRONIZED and not folder.is_dir():
        return recording
    return folder


def annotated_video_folder(*, recording: Path, run_id: int) -> Path:
    """The folder that holds the annotated videos of one run: the folder of `run_output_path` (ADR-JN12)."""
    return run_output_path(recording / ANNOTATED_VIDEOS_FOLDER_NAME / "video", run_id).parent


def discover_video_paths(*, folder: Path) -> tuple[Path, ...]:
    return tuple(sorted(path for path in folder.iterdir()
                        if path.is_file() and not path.name.startswith(".") and path.suffix.lower() in VIDEO_EXTENSIONS))
