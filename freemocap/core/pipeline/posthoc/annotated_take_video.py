"""The annotated video of a take camera: JPEG frames in MKV with its own timing sidecar (ADR-JN12).

skellyspecs recording-files SPEC.md section 18.2 (SFF-850, SFF-852, SFF-896, SFF-897) and SFF-723.
"""
import hashlib
import logging
import os
from pathlib import Path

import cv2
import numpy as np
from filelock import FileLock
from numpy.typing import NDArray
from skellycam.core.take_recorder import folder_files, sidecar
from skellycam.core.take_recorder.mkv import MkvFile
from skellycam.core.recorders.videos.video_derivation import VideoDerivation

from freemocap import __version__
from freemocap.core.recording.run_output_path import run_output_path
from freemocap.system.default_paths import ANNOTATED_VIDEOS_FOLDER_NAME

logger = logging.getLogger(__name__)

FORMAT_VERSION = "2.0.0-alpha.1"  # SFF-707: the version of `[tool.skellyspecs]` in pyproject.toml
WRITER = f"freemocap {__version__}"
JPEG_QUALITY = 90  # SFF-850: the IJG quality of the skellycam JPEG encoder
LOCK_TIMEOUT_S = 30.0  # other freemocap stages hold `.processing.lock` while they save


def camera_sidecar_path(camera_video: Path) -> Path | None:
    """The timing sidecar of a take camera file, or None when the video is not a take camera file."""
    path = camera_video.with_suffix(".csv")
    if camera_video.suffix != ".mkv":
        return None
    try:
        with open(path, "rb") as handle:
            first = handle.readline()
    except FileNotFoundError:
        return None
    return path if first == b"# skellyspecs=video_timing\n" else None


class AnnotatedTakeVideo:
    """Block k is camera block k: the drawn frame, or the camera bytes unchanged when position k was not
    processed or its row is `missing`. Offsets follow the skellycam camera writer: with one block in each
    cluster, the file position after mux k is the end of block k - 1."""

    def __init__(self, *, recording_path: Path, camera_video: Path, camera_sidecar: Path, run_id: int,
                 width: int, height: int) -> None:
        self.recording_path = recording_path
        camera = sidecar.read_strict(camera_sidecar)
        self.footer = camera.data[camera.ends[-1] if camera.ends else camera.header_end:]
        if not camera.has_end or any(line and not line.startswith(b"#") for line in self.footer.split(b"\n")):
            raise ValueError(f"The camera sidecar is not finished or has a bad row: {camera_sidecar}")
        replace = {b"format_version": FORMAT_VERSION, b"writer": WRITER}
        header, rate = [], None
        for line in camera.data[:camera.header_end].splitlines(keepends=True):
            key, _, value = line[2:].rstrip(b"\n").partition(b"=") if line.startswith(b"# ") else (None, b"", b"")
            if key == b"format_prerelease":  # an older skellycam wrote it; `format_version` now holds the pre-release
                continue
            rate = value if key == b"nominal_rate" else rate
            header.append(sidecar.header_line(key.decode(), replace[key]) if key in replace else line)
        if rate is None:
            raise ValueError(f"The camera sidecar has no nominal_rate: {camera_sidecar}")
        self.header = b"".join(header)
        self.rows = list(camera.rows)
        self.block_rows = [index for index, row in enumerate(self.rows) if row.byte_offset is not None]
        self.added = 0
        self.pending: tuple[int, bytes] | None = None
        self.video = run_output_path(
            recording_path / ANNOTATED_VIDEOS_FOLDER_NAME / f"{camera_video.stem}.annotated.mkv", run_id)
        self.timing = self.video.with_suffix(".csv")
        self.partial_video = self.video.with_name(f".{self.video.stem}.partial.mkv")
        self.partial_timing = self.video.with_name(f".{self.video.stem}.partial.csv")
        self.video.parent.mkdir(parents=True, exist_ok=True)
        self.partial_video.unlink(missing_ok=True)  # left by a stopped run; MkvFile creates exclusively
        num, den = (int(part) for part in rate.split(b"/"))
        self.source = open(camera_video, "rb")
        try:
            self.mkv: MkvFile | None = MkvFile(self.partial_video, num=num, den=den, width=width, height=height)
        except BaseException:
            self.source.close()
            raise

    def add(self, image: NDArray[np.uint8] | None) -> None:
        """Add the next camera block. `None` means that the run did not process this position."""
        if self.mkv is None or self.added >= len(self.block_rows):
            raise ValueError("The annotated take video has no camera block for this frame")
        index = self.block_rows[self.added]
        row = self.rows[index]
        if image is None or row.flags & sidecar.MISSING:
            self.source.seek(row.byte_offset)
            payload = self.source.read(row.byte_size)
            if len(payload) != row.byte_size:
                raise ValueError(f"The camera file ends inside block {self.added}")
        else:
            ok, encoded = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, JPEG_QUALITY])
            if not ok:
                raise RuntimeError(f"JPEG encoding failed for block {self.added}")
            payload = encoded.tobytes()
        self.mkv.mux(payload, row.frame)
        if self.pending is not None:
            self._place(self.mkv.tell())
        self.pending = (index, payload)
        self.added += 1

    def _place(self, block_end: int) -> None:
        index, payload = self.pending
        self.rows[index] = self.rows[index]._replace(byte_offset=block_end - len(payload), byte_size=len(payload))
        self.pending = None

    def publish(self) -> None:
        """Finish both partial files, rename the sidecar first and the video second, then list them in the manifest."""
        if self.mkv is None or self.added != len(self.block_rows):
            raise ValueError("Cannot publish an incomplete annotated take video")
        last_cluster = self.mkv.tell()
        self.mkv.close_container()
        if self.pending is not None:
            payload = self.pending[1]
            with open(self.partial_video, "rb") as handle:
                handle.seek(last_cluster)
                at = handle.read(len(payload) + 64).find(payload)
            if at < 0:
                raise OSError(f"The last block is not in the annotated video after the close: {self.partial_video}")
            self._place(last_cluster + at + len(payload))
        self.mkv.fsync()
        self.mkv.raw.close()
        self.mkv = None
        self.source.close()
        with open(self.partial_timing, "wb") as handle:
            handle.write(self.header + b"".join(sidecar.row_line(row) for row in self.rows) + self.footer)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(self.partial_timing, self.timing)
        os.replace(self.partial_video, self.video)
        record_annotated_files(recording_path=self.recording_path, paths=(self.timing, self.video))

    def close(self) -> None:
        try:
            if self.mkv is not None:
                self.mkv.close()
                self.mkv = None
        finally:
            self.source.close()
            self.partial_video.unlink(missing_ok=True)
            self.partial_timing.unlink(missing_ok=True)


def annotated_video_derivation(*, recording_path: Path, path: Path) -> VideoDerivation | None:
    """The source of an annotated video. An MP4 declares it in its container. A take MKV has no such tag: its source
    is the manifest camera of the `camera_label` of its sidecar, with one frame for each block (ADR-JN12)."""
    timing = camera_sidecar_path(path)
    if timing is None:
        return VideoDerivation.from_video(path=path)
    data = sidecar.read_strict(timing)
    label = next((line[len(b"# camera_label="):].decode() for line in data.data[:data.header_end].splitlines()
                  if line.startswith(b"# camera_label=")), None)
    manifest = folder_files.read_json(recording_path / folder_files.MANIFEST_NAME)
    cameras = manifest.get("cameras", []) if isinstance(manifest, dict) else []
    video = next((camera.get("video") for camera in cameras if camera.get("camera_label") == label), None)
    blocks = sum(row.byte_offset is not None for row in data.rows)
    return None if video is None else VideoDerivation(source_video=video, frame_count=blocks)


def record_annotated_files(*, recording_path: Path, paths: tuple[Path, ...]) -> None:
    """Add or replace the `files` items of annotated files in the take manifest (SFF-723, SFF-725, SFF-897)."""
    items = {}
    for path in paths:
        with open(path, "rb") as handle:
            digest = hashlib.file_digest(handle, "sha256").hexdigest()
        relative = path.relative_to(recording_path).as_posix()
        items[relative] = {"path": relative, "role": "annotated_video", "owner": "freemocap", "sha256": digest}
    manifest_path = recording_path / folder_files.MANIFEST_NAME
    with FileLock(recording_path / folder_files.LOCK_NAME, timeout=LOCK_TIMEOUT_S):
        manifest = folder_files.read_json(manifest_path)
        if not isinstance(manifest, dict):
            logger.warning("The take has no manifest; the annotated files are not listed: %s", recording_path)
            return
        files = [item for item in manifest.get("files", []) if item.get("path") not in items] + list(items.values())
        files.sort(key=lambda item: item["path"].encode("utf-8"))
        manifest.update(files=files, writer=WRITER)
        folder_files.write_whole(manifest_path, folder_files.json_bytes(manifest), LOCK_TIMEOUT_S)
