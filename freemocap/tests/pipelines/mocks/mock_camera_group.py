"""A mock camera group for realtime-pipeline tests.

The realtime pipeline is built around a live ``CameraGroup``, but it only ever
reads four things off it: ``ipc.global_kill_flag``, ``configs``, ``id`` and
``ring_infos``. The camera nodes and aggregator then attach readers to the *real*
skellycam frame rings by those names.

So instead of mocking the rings, we create **real** skellycam JPEG frame rings
and feed them frames read from recorded videos, encoded as JPEG — the camera
nodes, aggregator, triangulation, filtering and skeleton-fitting all run
unmodified. We fake only the camera-capture step, not the IPC / ring / processing
path. (Camera capture itself is trusted and not under test here.)

``MockCameraGroup`` subclasses the real ``CameraGroup`` so it satisfies the
``camera_group: CameraGroup`` beartype hints on the pipeline factories, but is
constructed via ``object.__new__`` to bypass the heavy (beartyped) dataclass
``__init__`` — we set only the attributes the realtime pipeline actually reads.
"""
import time
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from skellycam.core.camera.config.camera_config import CameraConfig, CameraConfigs
from skellycam.core.camera.config.image_resolution import ImageResolution
from skellycam.core.camera.config.image_rotation_types import RotationTypes
from skellycam.core.camera_group.camera_group import CameraGroup
from skellycam.core.ipc.frame_ring import NO_SAMPLE_NS, FrameRingWriter, camera_ring_info, create_session_rings
from skellycam.utilities.create_camera_group_id import create_camera_group_id

from freemocap.core.pipeline.posthoc.video_group_helper import VideoGroupHelper
from freemocap.core.reconstruction.recording_timing import RecordingGroupTiming


def build_camera_configs_from_videos(video_group: VideoGroupHelper) -> CameraConfigs:
    """One CameraConfig per video, matching each video's actual resolution.

    The ring sizes are derived from these configs, so they MUST match the
    frames we later write.
    """
    configs: CameraConfigs = {}
    for index, (camera_id, helper) in enumerate(video_group.videos.items()):
        meta = helper.metadata
        configs[camera_id] = CameraConfig(
            camera_id=camera_id,
            camera_index=index,
            resolution=ImageResolution(width=meta.width, height=meta.height),
            color_channels=3,
            rotation=RotationTypes.NO_ROTATION,
        )
    return configs


@dataclass
class _MockCameraGroupIPC:
    """Stand-in for CameraGroupIPC.

    ``CameraGroup.id`` reads ``ipc.group_id``; ``RealtimePipeline.create`` reads
    ``ipc.global_kill_flag``. Those two are the entire surface we need.
    """
    global_kill_flag: object
    group_id: str


class MockCameraGroup(CameraGroup):
    """Subclass of CameraGroup that feeds recorded-video frames into real frame rings."""

    @classmethod
    def create(cls, *, synchronized_videos_dir, global_kill_flag, recording_folder=None) -> "MockCameraGroup":
        paths = sorted(str(p) for p in Path(synchronized_videos_dir).glob("*.mp4"))
        if not paths:
            raise FileNotFoundError(f"No .mp4 videos found in {synchronized_videos_dir}")
        video_group = VideoGroupHelper.from_video_paths(video_paths=paths)
        rings, writers = {}, {}
        try:
            for helper in video_group.videos.values():
                helper.cache.max_size_mb = 8  # Sequential replay does not need a recording-sized cache.
            configs = build_camera_configs_from_videos(video_group)
            video_folder = Path(synchronized_videos_dir)
            recording_folder = Path(recording_folder) if recording_folder else (
                video_folder.parent.parent if video_folder.name == 'synchronized' else video_folder.parent)
            recording_timing = RecordingGroupTiming.resolve(recording_folder=recording_folder,
                videos=video_group.video_metadata_by_id, frame_numbers=tuple(range(video_group.frame_count)))
            # Preserve source intervals and camera offsets while mapping the recording
            # onto this process's monotonic clock. Replay speed never changes signal time.
            origin_s = min(item.timestamps_s[0] for item in recording_timing.cameras.values())
            origin_ns = time.perf_counter_ns()
            capture_times = {camera: origin_ns + np.rint((np.asarray(item.timestamps_s) - origin_s) * 1e9).astype(np.int64)
                             for camera, item in recording_timing.cameras.items()}
            # Lockstep replay needs only a few slots: 0.2 s of history.
            rings = create_session_rings(configs, history_s=0.2)
            writers = {camera_id: FrameRingWriter.attach(ring.name) for camera_id, ring in rings.items()}
            for writer in writers.values():
                writer.set_first_group_frame(0)  # host-api.md 5: a stand-in camera's ring frames are its group frames
        except BaseException:
            for writer in writers.values():
                writer.close()
            for ring in rings.values():
                ring.close_and_unlink()
            video_group.close()
            raise

        # Bypass the (beartyped) dataclass __init__ and set only what we need.
        self = object.__new__(cls)
        self.ipc = _MockCameraGroupIPC(
            global_kill_flag=global_kill_flag,
            group_id=create_camera_group_id(),
        )
        self.configs = configs
        self.cameras = None  # unused: realtime create/start/driver never touch it
        self.rings = rings
        self.ring_infos = {camera_id: camera_ring_info(configs[camera_id], ring) for camera_id, ring in rings.items()}
        self.started = True
        # mock-only state
        self._writers = writers
        self._video_group = video_group
        self.recording_timing = recording_timing
        self.capture_times_ns = capture_times
        self._next_frame = 0
        return self

    def ring_snapshot(self):
        """skellycam host-api.md 3, without the ring lock of a real group: no thread changes these rings."""
        return self.ring_generation, dict(self.ring_infos)

    # ``id`` and ``camera_ids`` are inherited from CameraGroup (read ipc.group_id
    # and configs respectively), so we don't redefine them.

    @property
    def frame_count(self) -> int:
        return self._video_group.frame_count

    def write_frame(self, frame_index: int) -> None:
        """Read ``frame_index`` from every video and write it into the rings as a JPEG.

        Frames are written sequentially from 0, so each ring's frame number
        equals ``frame_index``, as the lockstep gate of a camera group makes it.
        """
        if frame_index != self._next_frame or frame_index >= self.frame_count:
            raise ValueError(f"Expected next replay frame {self._next_frame}, got {frame_index}")
        for camera_id, helper in self._video_group.videos.items():
            image = helper.read_frame_number(frame_index)
            config = self.configs[camera_id]
            if image.shape != config.image_shape:
                raise ValueError(
                    f"Camera {camera_id} frame {frame_index} has shape {image.shape}, "
                    f"expected {config.image_shape}"
                )
            ok, jpeg = cv2.imencode('.jpg', image, (cv2.IMWRITE_JPEG_QUALITY, 95))
            if not ok:
                raise RuntimeError(f"JPEG encoding failed for camera {camera_id} frame {frame_index}")
            self._writers[camera_id].write(jpeg.tobytes(), frame_number=frame_index,
                                           arrival_ns=int(self.capture_times_ns[camera_id][frame_index]),
                                           sample_ns=NO_SAMPLE_NS, source_frame_number=frame_index, flags=0,
                                           rotation_cw_deg=0)
        self._next_frame += 1

    def close(self) -> None:
        try:
            for writer in self._writers.values():
                writer.close()
            for ring in self.rings.values():
                ring.close_and_unlink()
        finally:
            self._video_group.close()

    def __repr__(self) -> str:
        # Cheap repr: NEVER recurse into the rings.
        # (A giant recursive repr here previously blew the C stack when beartype
        # tried to format a type-violation error.)
        return (
            f"MockCameraGroup(id={self.ipc.group_id!r}, "
            f"camera_ids={list(self.configs.keys())})"
        )
