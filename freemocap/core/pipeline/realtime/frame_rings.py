"""The realtime pipeline's reads of SkellyCam's JPEG frame rings (skellycam specs/frame-ring.md).

Each process attaches its own readers by ring name and closes them itself. The pipeline names frames by group frame,
the gate count that pairs the frames of the cameras of a group. A ring numbers its frames from 0, also a ring that
SkellyCam made again, so group frame g is ring frame g - `first_group_frame` of each ring (skellycam
specs/host-api.md 5).
"""
from collections.abc import Iterable, Mapping

import cv2
import numpy as np
from freemocap_stream.image_payload import PayloadImage, encode_image_payload
from skellycam.core.ipc.frame_ring import CameraRingInfo, FrameRead, FrameRingReader, ReadResult

_ROTATE_CODES = {90: cv2.ROTATE_90_CLOCKWISE, 180: cv2.ROTATE_180, 270: cv2.ROTATE_90_COUNTERCLOCKWISE}
_JPEG_QUALITY = (cv2.IMWRITE_JPEG_QUALITY, 60)  # the quality of the old SkellyCam preview encoder
_PAST_ANY_FRAME = 2**63 - 1  # read() of a number past the head is answered from the ring header, with no payload copy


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


def read_after(reader: FrameRingReader, last: int) -> FrameRead:
    """The newest frame after frame `last`, with the probe of SkellyCam's preview relay (frame-ring.md 6.2, 6.5).

    NOT_YET_WRITTEN when there is no frame after `last`, CLOSED when the ring is closed: both from the ring header,
    with no payload copy. A newer frame costs one payload copy, or two when two or more frames are new."""
    probe = reader.read(last + 2)
    if probe.result is ReadResult.CLOSED:
        return probe
    if probe.result is ReadResult.NOT_YET_WRITTEN:
        return reader.read(last + 1)
    return reader.read_newest()


def read_group(reader: FrameRingReader, group_frame: int) -> FrameRead:
    """The read of group frame `group_frame`: ring frame `group_frame - first_group_frame` (host-api.md 5).

    NOT_YET_WRITTEN while the ring has no group frame (-1, before its camera joins the gate). A group frame before the
    first frame of the ring gives a negative ring frame, which the ring answers with no frame."""
    first = reader.first_group_frame
    if first < 0:
        return FrameRead(ReadResult.NOT_YET_WRITTEN, group_frame, 0, 0, 0, 0, 0, 0, 0, None)
    return reader.read(group_frame - first)


def newest_group_frame_number(readers: Mapping[str, FrameRingReader], newest: dict[str, int]) -> int:
    """The newest group frame that each camera has written; -1 before that.

    `newest` holds the newest ring frame number seen of each camera (-1 at the start) and is updated, so that a ring
    with no new frame costs no payload copy. A closed ring keeps its number; `any_ring_closed` tells it."""
    groups = []
    for camera_id, reader in readers.items():
        read = read_after(reader, newest[camera_id])
        if read.result not in (ReadResult.NOT_YET_WRITTEN, ReadResult.CLOSED):
            newest[camera_id] = read.frame_number
        first = reader.first_group_frame
        groups.append(first + newest[camera_id] if first >= 0 and newest[camera_id] >= 0 else -1)
    return min(groups, default=-1)


def any_ring_closed(readers: Iterable[FrameRingReader]) -> bool:
    """SkellyCam closes a ring when its camera stops or the ring is made again with a new name."""
    return any(reader.read(_PAST_ANY_FRAME).result is ReadResult.CLOSED for reader in readers)


def newest_camera_reads(readers: Mapping[str, FrameRingReader], newest: dict[str, list]) -> dict[str, FrameRead]:
    """The newest image of each camera once every camera has a new frame; else {}.

    Each camera gives its own newest frame: the camera-only preview does not pair by group frame. `newest` keeps
    [reader, last frame number, newest OK read or None, new] of each camera between calls. A frame with no image (flagged, oversize) counts as new and leaves its camera out."""
    for camera_id in newest.keys() - readers.keys():
        del newest[camera_id]
    for camera_id, reader in readers.items():
        state = newest.get(camera_id)
        if state is None or state[0] is not reader:  # a new ring numbers its frames from 0 again
            state = newest[camera_id] = [reader, -1, None, False]
        read = read_after(reader, state[1])
        if read.result in (ReadResult.NOT_YET_WRITTEN, ReadResult.CLOSED, ReadResult.LAPPED):
            continue
        state[1:] = [read.frame_number, read if read.result is ReadResult.OK else None, True]
    if not all(state[3] for state in newest.values()):
        return {}
    for state in newest.values():
        state[3] = False
    return {camera_id: state[2] for camera_id, state in newest.items() if state[2] is not None}


def upright_bgr(read: FrameRead) -> np.ndarray:
    """The BGR image of an OK read of a JPEG ring, turned by its rotation."""
    image = cv2.imdecode(np.frombuffer(read.payload, np.uint8), cv2.IMREAD_COLOR)
    if image is None:
        raise ValueError(f"Frame {read.frame_number} is not a JPEG that OpenCV decodes")
    code = _ROTATE_CODES.get(read.rotation_cw_deg)
    return image if code is None else cv2.rotate(image, code)


def read_group_frame(readers: Mapping[str, FrameRingReader], frame_number: int) -> dict[str, FrameRead]:
    """The OK reads of group frame `frame_number`. A camera with no image of that frame is left out."""
    reads = {camera_id: read_group(reader, frame_number) for camera_id, reader in readers.items()}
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
