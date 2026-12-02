"""A realtime pipeline's view of a SkellyCam camera group.

SkellyCam owns capture, recording and the frame rings. This view keeps the ring names of the group at pipeline start:
the pipeline's workers attach to those rings, and the preview of a processed frame reads the same rings. It never
copies, renumbers or closes capture.
"""
import logging
import threading
from types import SimpleNamespace

from skellycam.core.camera_group.camera_group import CameraGroup
from skellycam.core.ipc.frame_ring import FrameRead

from freemocap.core.pipeline.realtime.frame_rings import attach_readers, close_readers, read_group_frame

logger = logging.getLogger(__name__)


class CaptureGroup:
    """A pipeline view of a capture group; closing it never closes capture."""

    def __init__(self, source: CameraGroup, global_kill_flag):
        self._source = source
        self.ipc = SimpleNamespace(global_kill_flag=global_kill_flag)
        self.ring_infos = dict(source.ring_infos)
        self._readers = attach_readers(self.ring_infos)
        self._lock = threading.Lock()  # the preview reads on the event loop; a pipeline shutdown closes on a thread

    @property
    def id(self):
        return self._source.id

    @property
    def camera_ids(self):
        return self._source.camera_ids

    @property
    def configs(self):
        return self._source.configs

    @property
    def started(self):
        return self._source.started

    @property
    def rings_changed(self) -> bool:
        """True when the group's ring names differ from those at pipeline start: a camera was restarted, added or
        removed, or is in a reopen. A new ring numbers its frames from 0 again, so its frame N is not the others'."""
        # dict() copies in one step; SkellyCam changes the dict on the event loop.
        return ({info.jpeg_ring_name for info in dict(self._source.ring_infos).values()}
                != {info.jpeg_ring_name for info in self.ring_infos.values()})

    def close_transport(self):
        """End this pipeline's use of the camera group; the group keeps its rings."""
        with self._lock:
            close_readers(self._readers)

    async def update_camera_settings(self, requested_configs):
        return await self._source.update_camera_settings(requested_configs)

    def read_group_frame(self, frame_number: int) -> dict[str, FrameRead]:
        """The OK reads of group frame `frame_number`; empty after `close_transport`."""
        with self._lock:
            return read_group_frame(self._readers, frame_number)
