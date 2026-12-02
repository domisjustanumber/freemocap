"""The realtime pipeline's reads of SkellyCam's JPEG frame rings (skellycam specs/frame-ring.md).

Each process attaches its own readers by ring name and closes them itself. Frame N of each camera of a group is one
group frame: SkellyCam's lockstep gate gives the cameras equal frame numbers (skellycam specs/windows-capture.md 5.3).
"""
import struct
from collections.abc import Iterable, Mapping

import cv2
import numpy as np
from freemocap_stream.image_payload import PayloadImage, encode_image_payload
from skellycam.core.ipc.frame_ring import CameraRingInfo, FrameRead, FrameRingReader, ReadResult
from skellycam.core.ipc.frame_ring.layout import CLOSED_OFFSET, HEAD_OFFSET

_ROTATE_CODES = {90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_COUNTERCLOCKWISE}
_JPEG_QUALITY = (cv2.IMWRITE_JPEG_QUALITY, 60)  # the quality of the old SkellyCam preview encoder


def attach_readers(ring_infos: Mapping[str, CameraRingInfo]) -> dict[str, FrameRingReader]:
    readers: dict[str, FrameRingReader] = {}
    try:
        for camera_id, info in ring_infos.items():
            readers[camera_id] = FrameRingReader.attach(info.jpeg_ring_name)
    except BaseException:
        close_readers(readers)
        raise
    return readers


def close_readers(readers: dict[str, FrameRingReader]) -> None:
    for reader in readers.values():
        reader.close()
    readers.clear()


def _header_field(reader: FrameRingReader, fmt: str, offset: int) -> int:
    # shortcut: FrameRingReader has no public head or closed; use them when SkellyCam adds them.
    return struct.unpack_from(fmt, reader._view, offset)[0]


def newest_group_frame_number(readers: Iterable[FrameRingReader]) -> int:
    """The newest frame number that each camera has written; -1 before that."""
    return min((_header_field(reader, "<q", HEAD_OFFSET) for reader in readers), default=-1)


def any_ring_closed(readers: Iterable[FrameRingReader]) -> bool:
    """SkellyCam closes a ring when its camera stops or the ring is made again with a new name."""
    return any(_header_field(reader, "<I", CLOSED_OFFSET) for reader in readers)


def upright_bgr(read: FrameRead) -> np.ndarray:
    """The BGR image of an OK read of a JPEG ring, turned by its rotation."""
    image = cv2.imdecode(np.frombuffer(read.payload, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"Frame {read.frame_number} is not a JPEG that OpenCV decodes")
    code = _ROTATE_CODES.get(read.rotation_cw_deg)
    return image if code is None else cv2.rotate(image, code)


def read_group_frame(readers: Mapping[str, FrameRingReader], frame_number: int) -> dict[str, FrameRead]:
    """The OK reads of frame `frame_number`. A camera with no image of that frame is left out."""
    reads = {camera_id: reader.read(frame_number) for camera_id, reader in readers.items()}
    return {camera_id: read for camera_id, read in reads.items() if read.result is ReadResult.OK}


def encode_group_payload(frame_number: int, reads: Mapping[str, FrameRead],
                         ring_infos: Mapping[str, CameraRingInfo]) -> tuple[float, bytes]:
    """The image payload of a frame message and the mean arrival time (ns) of its frames.

    An upright JPEG goes through unchanged, at its capture size. A turned one is decoded, turned and encoded again,
    because the client draws the image as it comes."""
    images = []
    for camera_id, read in reads.items():
        info = ring_infos[camera_id]
        if read.rotation_cw_deg == 0:
            jpeg, width, height = read.payload, info.mode.width, info.mode.height
        else:
            image = upright_bgr(read)
            ok, encoded = cv2.imencode(".jpg", image, _JPEG_QUALITY)
            if not ok:
                raise RuntimeError(f"JPEG encoding failed for camera {camera_id}")
            jpeg, (height, width) = encoded.tobytes(), image.shape[:2]
        images.append(PayloadImage(camera_id=camera_id, camera_index=info.camera_index, width=width, height=height,
                                   jpeg=jpeg))
    timestamp = float(np.mean([read.arrival_ns for read in reads.values()]))
    return timestamp, encode_image_payload(frame_number, images)
