"""Real SkellyCam JPEG frame rings for tests, with one writer each, as a camera process holds it."""
from contextlib import contextmanager

import cv2
import numpy as np
from skellycam.core.camera.config.camera_config import CameraConfig
from skellycam.core.camera.config.image_resolution import ImageResolution
from skellycam.core.ipc.frame_ring import NO_SAMPLE_NS, FrameRingWriter, camera_ring_info, create_session_rings


def jpeg(width: int = 64, height: int = 48) -> bytes:
    image = np.zeros((height, width, 3), np.uint8)
    image[: height // 2, : width // 4] = 255  # a bright top-left corner shows the rotation
    return cv2.imencode(".jpg", image)[1].tobytes()


@contextmanager
def jpeg_rings(camera_ids, width: int = 64, height: int = 48, first_group_frames=None):
    """Yield the ring creators, writers and `CameraRingInfo` of each camera; close and unlink them at the end.

    Each ring has the `first_group_frame` of `first_group_frames` (default 0, as a camera of the first gate round;
    -1 leaves the ring before its gate join, skellycam host-api.md 5)."""
    configs = {camera_id: CameraConfig(camera_id=camera_id, camera_index=index,
                                       resolution=ImageResolution(width=width, height=height))
               for index, camera_id in enumerate(camera_ids)}
    creators = create_session_rings(configs, history_s=0.1)
    writers = {camera_id: FrameRingWriter.attach(creator.name) for camera_id, creator in creators.items()}
    for camera_id, writer in writers.items():
        writer.set_first_group_frame((first_group_frames or {}).get(camera_id, 0))
    try:
        yield creators, writers, {camera_id: camera_ring_info(configs[camera_id], creator)
                                  for camera_id, creator in creators.items()}
    finally:
        for writer in writers.values():
            writer.close()
        for creator in creators.values():
            creator.close_and_unlink()


def write(writer: FrameRingWriter, number: int, payload: bytes, *, arrival_ns: int | None = None, flags: int = 0,
          rotation: int = 0) -> None:
    writer.write(payload, frame_number=number, arrival_ns=1_000 + number if arrival_ns is None else arrival_ns,
                 sample_ns=NO_SAMPLE_NS, source_frame_number=number, flags=flags, rotation_cw_deg=rotation)
