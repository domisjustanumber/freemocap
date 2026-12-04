"""The stand-in camera group of the `realtime-session` and `preview-payload` checks (`freemocap/certification.py`): a
skellycam `CameraGroup` with one camera and no device. It owns one JPEG frame ring that skellycam's ring code creates (`create_session_rings`, the
call and layout of a camera group), and the check writes its test frames into it as a camera process writes captured
frames. No camera, camera process or skellycam process exists.

skellycam has no public constructor of a camera group without its `CameraManager`, which creates the camera processes,
so this subclass sets only the fields that `CaptureGroup` and the realtime pipeline read: `ipc.group_id`, `configs`,
`ring_infos`, `ring_generation` (0: its rings never change) and `started`. Its ring has `first_group_frame` 0, as
skellycam specs/host-api.md 5 asks of a stand-in camera."""
import time
from types import SimpleNamespace

from skellycam.core.camera.config.camera_config import CameraConfig
from skellycam.core.camera.config.image_resolution import ImageResolution
from skellycam.core.camera_group.camera_group import CameraGroup
from skellycam.core.ipc.frame_ring import NO_SAMPLE_NS, FrameRingWriter, camera_ring_info, create_session_rings
from skellycam.utilities.create_camera_group_id import create_camera_group_id


class StandInCameraGroup(CameraGroup):
    __repr__ = object.__repr__  # the dataclass repr would walk the rings

    def __init__(self, height: int, width: int):  # its own signature: the dataclass one takes the camera processes
        config = CameraConfig(camera_id="0", camera_index=0, resolution=ImageResolution(width=width, height=height),
                              color_channels=3)
        self.ipc = SimpleNamespace(group_id=create_camera_group_id())  # `CameraGroup.id` reads it
        self.configs = {config.camera_id: config}
        self.cameras = None
        self.rings = create_session_rings(self.configs)
        self.ring_infos = {camera_id: camera_ring_info(config, ring) for camera_id, ring in self.rings.items()}
        self.started = True
        self._writer = FrameRingWriter.attach(self.rings["0"].name)
        self._writer.set_first_group_frame(0)  # before the first write: its ring frame numbers are its group frames

    def ring_snapshot(self):
        """host-api.md 3, without the ring lock of a real group: no thread changes these rings."""
        return self.ring_generation, dict(self.ring_infos)

    def write(self, frame_number: int, jpeg: bytes, rotation_cw_deg: int = 0) -> None:
        """Put `jpeg` in the ring as frame `frame_number`, with its rotation; frames go in order from 0."""
        self._writer.write(jpeg, frame_number=frame_number, arrival_ns=time.perf_counter_ns(), sample_ns=NO_SAMPLE_NS,
                           source_frame_number=frame_number, flags=0, rotation_cw_deg=rotation_cw_deg)

    def close(self) -> None:
        self._writer.close()
        for ring in self.rings.values():
            ring.close_and_unlink()
