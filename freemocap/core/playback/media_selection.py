"""Recording video discovery shared by inventory and streaming consumers."""

import math
from enum import StrEnum
from itertools import takewhile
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


def _group_position(video: Path) -> float:
    """The place of a take file in its camera group, from its timing sidecar; a file with no such line comes last."""
    try:
        with open(video.with_suffix(".csv"), "rb") as handle:
            header = takewhile(lambda line: line.startswith(b"#"), handle)
            position = next((line.partition(b"=")[2].strip() for line in header if line.startswith(b"# group_position=")), b"")
    except FileNotFoundError:
        return math.inf
    return float(position) if position.isdigit() else math.inf


def discover_video_paths(*, folder: Path) -> tuple[Path, ...]:
    """The videos of a folder in the order of the take player: by camera group position, then by name. The raw and the
    annotated files of a take carry the same position, so a camera keeps its place in both."""
    return tuple(sorted((path for path in folder.iterdir()
                         if path.is_file() and not path.name.startswith(".") and path.suffix.lower() in VIDEO_EXTENSIONS),
                        key=lambda path: (_group_position(path), path)))
