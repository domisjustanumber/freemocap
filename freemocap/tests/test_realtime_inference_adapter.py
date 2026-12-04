import multiprocessing
import time
import unittest
from concurrent.futures import Future
from functools import partial
from unittest.mock import Mock, patch

import numpy as np

from freemocap.core.pipeline.abcs.pipeline_ipc import PipelineIPC
from freemocap.core.pipeline.inference_service import InferenceMode, InferenceRequest, InferenceService
from freemocap.core.pipeline.pipeline_stage_timer import PipelineStageTimer
from freemocap.core.pipeline.realtime.camera_node import CameraNode
from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
from freemocap.core.pipeline.realtime.realtime_pipeline_config import RealtimePipelineConfig
from freemocap.core.pipeline.realtime.realtime_skeleton_inference_node import RealtimeSkeletonInferenceNode
from freemocap.pubsub.pubsub_topics import ProcessFrameNumberMessage
from skellycam.core.ipc.frame_ring import CameraRingInfo
from skellytracker.core.data_primitives.observation import Observation

from freemocap.tests.pipelines.mocks.rings import jpeg, jpeg_rings, write


class RealtimeInferenceAdapterTests(unittest.TestCase):
    def test_adapter_submits_to_service_and_publishes_matching_results(self) -> None:
        for detector in ("rtmpose", "mediapipe"):
            with self.subTest(detector=detector):
                queues = [multiprocessing.Queue() for _ in range(5)]
                requests, configs, results, timings, logs = queues
                ipc = PipelineIPC(pipeline_id="live", ws_queue=logs,
                    global_kill_flag=multiprocessing.Value("b", False),
                    heartbeat_timestamp=multiprocessing.Value("d", time.perf_counter()))
                service = Mock(spec=InferenceService)
                client = service.register.return_value
                client.failure = None
                camera_ids = ["left", "right", "overhead"]

                def infer(request: InferenceRequest) -> Future[dict[str, Observation]]:
                    future: Future[dict[str, Observation]] = Future()
                    future.set_result({key: Observation(frame_number=request.frame_number,
                        image_size=(48, 64), stages={}) for key in request.images})
                    ipc.shutdown_pipeline()
                    return future

                client.submit.side_effect = infer
                config = RealtimePipelineConfig(camera_node_config={"detector_type": detector})
                requests.put(ProcessFrameNumberMessage(frame_number=7))
                try:
                    # The overhead ring was made again at group frame 3: its ring frame 4 is group frame 7.
                    with jpeg_rings(camera_ids, first_group_frames={"overhead": 3}) as (_, writers, ring_infos):
                        for index, camera_id in enumerate(camera_ids):
                            write(writers[camera_id], 4 if camera_id == "overhead" else 7, jpeg(),
                                  arrival_ns=1_001_000_000 + index * 2_000_000, rotation=90 * index)
                        RealtimeSkeletonInferenceNode._run(camera_group_id="group", camera_ids=camera_ids,
                            pipeline_config=config, ipc=ipc, shutdown_self_flag=multiprocessing.Value("b", False),
                            ring_infos=ring_infos, process_frame_number_sub=requests,
                            pipeline_config_sub=configs, skeleton_result_pub=results, timing_pub=timings,
                            inference_service=service)
                    result = results.get(timeout=2)
                    self.assertEqual(result.frame_number, 7)
                    self.assertEqual(set(result.per_camera_skeleton), set(camera_ids))
                    request = client.submit.call_args.args[0]
                    self.assertEqual(request.timestamps_ms, {"left": 1001.0, "right": 1003.0, "overhead": 1005.0})
                    # skellytracker gets the ring JPEG untouched and turns it itself.
                    self.assertEqual(request.images, dict.fromkeys(camera_ids, jpeg()))
                    self.assertEqual(request.rotations_deg, {"left": 0, "right": 90, "overhead": 180})
                    registration = service.register.call_args.args[0]
                    self.assertEqual(registration.mode, InferenceMode.REALTIME)
                    self.assertEqual((registration.detector_type, registration.camera_ids), (detector, tuple(camera_ids)))
                    self.assertEqual(registration.pipeline_id, ipc.pipeline_id)
                    # The default config times nothing: no skellytracker sink and nothing on the timing topic.
                    self.assertIsNone(registration.timing_sink)
                    self.assertTrue(timings.empty())
                    client.close.assert_called_once()
                finally:
                    for queue in queues:
                        queue.close()
                        queue.join_thread()


class RealtimeTimingEventTests(unittest.TestCase):
    """With pipeline times on, the nodes flush task events with perf_counter_ns ends on the timing topic."""

    def setUp(self) -> None:
        self.ipc = PipelineIPC(pipeline_id="live", ws_queue=multiprocessing.Queue(),
                               global_kill_flag=multiprocessing.Value("b", False),
                               heartbeat_timestamp=multiprocessing.Value("d", time.perf_counter()))

    def queues(self, count: int) -> list[multiprocessing.Queue]:
        queues = [multiprocessing.Queue() for _ in range(count)]
        for queue in queues:
            self.addCleanup(queue.join_thread)
            self.addCleanup(queue.close)
        return queues

    def test_skeleton_inference_flushes_its_spans_and_the_skellytracker_spans_of_the_frame(self) -> None:
        requests, configs, results, timings = self.queues(4)
        service = Mock(spec=InferenceService)
        client = service.register.return_value
        client.failure = None
        camera_ids = ["left", "right"]
        images = dict.fromkeys(camera_ids, np.zeros((8, 12, 3), dtype=np.uint8))

        def infer(request: InferenceRequest) -> Future[dict[str, Observation]]:
            # As the service runs it: skellytracker's sink records reach the deque before the future resolves.
            sink = service.register.call_args.args[0].timing_sink
            sink({"schema": "skellytracker.timing/1", "nodes": []})
            for node_id, span in (("wholebody", "inference"), ("pipeline", "run")):
                sink({"images": [{"frame_index": request.frame_number, "camera_id": camera} for camera in request.images],
                      "node_id": node_id, "span": span, "batch_size": len(request.images), "start_ns": 10, "end_ns": 20})
            future: Future[dict[str, Observation]] = Future()
            future.set_result({key: Observation(frame_number=request.frame_number, image_size=(8, 12), stages={})
                               for key in request.images})
            self.ipc.shutdown_pipeline()
            return future

        client.submit.side_effect = infer
        requests.put(ProcessFrameNumberMessage(frame_number=7))
        node = "freemocap.core.pipeline.realtime.realtime_skeleton_inference_node"
        with patch(f"{node}.attach_readers", return_value={}), \
             patch(f"{node}._read_frames", return_value=(images, dict.fromkeys(camera_ids, 1.0), None)), \
             patch(f"{node}.PipelineStageTimer", partial(PipelineStageTimer, flush_interval=0.0)):
            RealtimeSkeletonInferenceNode._run(camera_group_id="group", camera_ids=camera_ids,
                pipeline_config=RealtimePipelineConfig(log_pipeline_times=True), ipc=self.ipc,
                shutdown_self_flag=multiprocessing.Value("b", False),
                ring_infos=dict.fromkeys(camera_ids, Mock(spec=CameraRingInfo)),
                process_frame_number_sub=requests, pipeline_config_sub=configs, skeleton_result_pub=results,
                timing_pub=timings, inference_service=service)
        message = timings.get(timeout=5)
        events = {event.stage: event for event in message.events}
        self.assertEqual(set(events), {"frame_read", "predict_batch", "wholebody.inference", "pipeline.run"})
        self.assertEqual(events["predict_batch"].task_id, "7:batch:skeleton_inference:predict_batch")
        self.assertEqual(events["wholebody.inference"].parent_task_ids, ["live:7:batch:skeleton_inference:pipeline.run"])
        self.assertEqual({event.frame_number for event in message.events}, {7})
        self.assertEqual({event.batch_size for event in message.events}, {2})
        self.assertLessEqual(events["frame_read"].end_time_ns, events["predict_batch"].start_time_ns)
        self.assertEqual(message.samples["predict_batch"], [events["predict_batch"].duration_ms])
        self.assertEqual(message.samples["predict_per_camera"], [events["predict_batch"].duration_ms / 2])

    def test_camera_node_flushes_one_charuco_detection_event(self) -> None:
        requests, configs, outputs, timings = self.queues(4)
        requests.put(ProcessFrameNumberMessage(frame_number=104))  # a group frame; the ring starts at group frame 100
        node = "freemocap.core.pipeline.realtime.camera_node"
        with jpeg_rings(["left"], first_group_frames={"left": 100}) as (_, writers, ring_infos), \
             patch(f"{node}.create_charuco_detector"), \
             patch(f"{node}.board_observation", side_effect=lambda *args: self.ipc.shutdown_pipeline()), \
             patch(f"{node}.PipelineStageTimer", partial(PipelineStageTimer, flush_interval=0.0)):
            write(writers["left"], 4, jpeg(), arrival_ns=2_000_000_000)
            CameraNode._run(camera_id="left", ipc=self.ipc, config=CameraNodeConfig(charuco_tracking_enabled=True),
                            process_frame_number_sub=requests, pipeline_config_sub=configs, camera_output_pub=outputs,
                            timing_pub=timings, shutdown_self_flag=multiprocessing.Value("b", False),
                            ring_info=ring_infos["left"], log_pipeline_times=True)
        output = outputs.get(timeout=5)
        self.assertEqual((output.frame_number, output.capture_timestamp_ns, output.capture_timestamp_s), (104, 2_000_000_000, 2.0))
        message = timings.get(timeout=5)
        (event,) = message.events
        self.assertEqual((event.task_id, event.stage, event.camera_id, event.frame_number),
                         ("104:left:camera:charuco_detection", "charuco_detection", "left", 104))
        self.assertGreaterEqual(event.end_time_ns, event.start_time_ns)
        self.assertEqual(message.samples["charuco_detection"], [event.duration_ms])


if __name__ == "__main__":
    unittest.main()

