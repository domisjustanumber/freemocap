"""The decode of a frame in the realtime camera node (ADR-20H2).

The rules:
- `CameraNode._run` decodes a frame (`upright_bgr`) only when charuco detection runs on it: a detector exists, the read
  is `OK`, and the frame number is after the skip window of the last miss.
- A frame with no detection gets no decode. Its output message stays the same. Thus a corrupt JPEG does not stop the
  node when no detection runs.
- The decode stays outside the timing of the `charuco_detection` stage and of `total_camera_node`.
"""
import multiprocessing
import threading
import time
from unittest.mock import patch

import pytest

from freemocap.core.pipeline.abcs.pipeline_ipc import PipelineIPC
from freemocap.core.pipeline.realtime import camera_node as module
from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
from freemocap.pubsub.pubsub_topics import ProcessFrameNumberMessage
from freemocap.tests.pipelines.mocks.rings import jpeg, jpeg_rings, write

SKIP = module._CHARUCO_MISS_SKIP_FRAMES


@pytest.mark.parametrize("charuco, decoded", [
    (False, []),
    (True, [0, SKIP + 1]),  # each miss skips detection for the next SKIP frames
])
def test_decode_only_when_detection_runs(charuco, decoded):
    requests, configs, outputs, timings, logs = (multiprocessing.Queue() for _ in range(5))
    ipc = PipelineIPC(pipeline_id="live", ws_queue=logs, global_kill_flag=multiprocessing.Value("b", False),
                      heartbeat_timestamp=multiprocessing.Value("d", time.perf_counter()))
    stop = multiprocessing.Value("b", False)
    decodes, frames = [], list(range(SKIP + 3))
    node = "freemocap.core.pipeline.realtime.camera_node"
    with jpeg_rings(["left"]) as (_, writers, ring_infos), \
         patch(f"{node}.upright_bgr", side_effect=lambda read: decodes.append(read.frame_number) or "image"), \
         patch(f"{node}.create_charuco_detector"), \
         patch(f"{node}.board_observation", return_value=None):  # the board is never seen
        worker = threading.Thread(target=module.CameraNode._run, kwargs=dict(
            camera_id="left", ipc=ipc, config=CameraNodeConfig(charuco_tracking_enabled=charuco),
            process_frame_number_sub=requests, pipeline_config_sub=configs, camera_output_pub=outputs,
            timing_pub=timings, shutdown_self_flag=stop, ring_info=ring_infos["left"]))
        worker.start()
        try:
            published = []
            for number in frames:  # one frame at a time, so that no read is lapped
                write(writers["left"], number, jpeg())
                requests.put(ProcessFrameNumberMessage(frame_number=number))
                published.append(outputs.get(timeout=5))
        finally:
            stop.value = True
            worker.join(timeout=5)
    assert decodes == decoded
    assert [(output.frame_number, output.dropped) for output in published] == [(number, False) for number in frames]
