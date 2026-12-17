"""The realtime camera node, skeleton inference node and aggregator, on real SkellyCam frame rings.

The nodes read group frame `g` of a ring as ring frame `g - first_group_frame` (skellycam host-api.md 5), so a ring
made again at another group frame pairs with its partners. No check of the arrival times of one group frame stops
the pipeline: the 250 ms check and its limit of 5 fps are removed (ADR-0QFM).

A lapped read of a requested group frame is a dropped frame, not an error (skellycam frame-ring.md 6.3). The camera
node publishes a `CameraNodeOutputMessage` with `dropped=True` and no capture times, and continues. The aggregator
discards the outputs of that frame and each later output for a frame that is not after it, logs one WARNING with
the run total, and requests the newest group frame (ADR-RD7N).

The rules of the dropped frame (ADR-RD7N):

- The camera node treats a `MISSING` read as a `LAPPED` read and logs it at DEBUG. Each other result that is not
  `OK`, `FLAGGED`, `OVERSIZE` or `CLOSED` still raises. `dropped` of `CameraNodeOutputMessage` is `False` by default.
- The aggregator never assembles one multi-camera frame from different frame numbers, and it does not wait for a
  frame that one camera dropped.
- The aggregator logs the WARNING at most one time in each `_DROPPED_FRAME_LOG_INTERVAL_SECONDS` (1.0 s). With
  `log_pipeline_times`, it records one `dropped_frames` sample (count 1) for each dropped group frame, and the timing
  report shows it in the aggregator section.
- There is no other guard against a loop: the bootstrap requests a frame only when the newest group frame is more
  than `latest_requested_frame`, so each new group frame gets at most one request, also when each read is lapped.
"""
import multiprocessing
import threading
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
from freemocap.core.pipeline.realtime.realtime_aggregator_node import RealtimeAggregatorNode
from freemocap.core.pipeline.realtime.realtime_skeleton_inference_node import RealtimeSkeletonInferenceNode
from freemocap.pubsub.pubsub_topics import CameraNodeOutputMessage, ProcessFrameNumberMessage
from skellycam.core.ipc.frame_ring import CameraRingInfo, FrameRead, ReadResult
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
        reads = dict.fromkeys(camera_ids, FrameRead(ReadResult.OK, 7, 1_000_000, 0, 0, 7, 0, 0, 4, b"jpeg"))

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
             patch(f"{node}._read_frames", return_value=reads), \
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

    def test_legacy_tracker_decode_is_its_own_span_and_frame_read_excludes_it(self) -> None:  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
        requests, configs, results, timings = self.queues(4)
        service = Mock(spec=InferenceService)
        client = service.register.return_value
        client.failure = None
        camera_ids = ["left", "right"]

        def infer(request: InferenceRequest) -> Future[dict[str, Observation]]:
            future: Future[dict[str, Observation]] = Future()
            future.set_result({key: Observation(frame_number=request.frame_number, image_size=(8, 12), stages={})
                               for key in request.images})
            self.ipc.shutdown_pipeline()
            return future

        def slow_decode(read):
            time.sleep(0.03)
            return np.zeros((8, 12, 3), dtype=np.uint8)

        client.submit.side_effect = infer
        requests.put(ProcessFrameNumberMessage(frame_number=7))
        node = "freemocap.core.pipeline.realtime.realtime_skeleton_inference_node"
        config = RealtimePipelineConfig(log_pipeline_times=True,
                                        skeleton_inference_node_config={"legacy_tracker_benchmark": True})
        with jpeg_rings(camera_ids) as (_, writers, ring_infos), \
             patch(f"{node}.upright_bgr", side_effect=slow_decode), \
             patch(f"{node}.PipelineStageTimer", partial(PipelineStageTimer, flush_interval=0.0)):
            for writer in writers.values():
                write(writer, 7, jpeg())
            RealtimeSkeletonInferenceNode._run(camera_group_id="group", camera_ids=camera_ids,
                pipeline_config=config, ipc=self.ipc, shutdown_self_flag=multiprocessing.Value("b", False),
                ring_infos=ring_infos, process_frame_number_sub=requests, pipeline_config_sub=configs,
                skeleton_result_pub=results, timing_pub=timings, inference_service=service)
        events = {event.stage: event for event in timings.get(timeout=5).events}
        self.assertEqual(set(events), {"frame_read", "frame_decode", "predict_batch"})
        read, decode, predict = events["frame_read"], events["frame_decode"], events["predict_batch"]
        self.assertEqual(decode.task_id, "7:batch:skeleton_inference:frame_decode")
        self.assertEqual(decode.batch_size, 2)
        self.assertLess(read.duration_ms, 30, "Frame read must not hold the decode")
        self.assertGreaterEqual(decode.duration_ms, 60, "two decodes of 30 ms")
        self.assertLessEqual(read.end_time_ns, decode.start_time_ns)
        self.assertLessEqual(decode.end_time_ns, predict.start_time_ns)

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
        decode, event = message.events
        self.assertEqual((decode.task_id, decode.stage, decode.camera_id, decode.frame_number),
                         ("104:left:camera:frame_decode", "frame_decode", "left", 104))
        self.assertEqual((event.task_id, event.stage, event.camera_id, event.frame_number),
                         ("104:left:camera:charuco_detection", "charuco_detection", "left", 104))
        self.assertLessEqual(decode.end_time_ns, event.start_time_ns, "the detection span does not hold the decode")
        self.assertGreaterEqual(event.end_time_ns, event.start_time_ns)
        self.assertEqual(message.samples["charuco_detection"], [event.duration_ms])


class LappedReadTests(unittest.TestCase):
    """A lapped read is a dropped frame, not an error (skellycam specs/frame-ring.md 6.3)."""

    def setUp(self) -> None:
        self.ipc = PipelineIPC(pipeline_id="live", ws_queue=multiprocessing.Queue(),
                               global_kill_flag=multiprocessing.Value("b", False),
                               heartbeat_timestamp=multiprocessing.Value("d", time.perf_counter()))

    queues = RealtimeTimingEventTests.queues

    def test_camera_node_publishes_a_dropped_output_for_a_lapped_read_and_stays_alive(self) -> None:
        requests, configs, outputs, timings = self.queues(4)
        stop = multiprocessing.Value("b", False)
        with jpeg_rings(["left"]) as (_, writers, ring_infos):
            for number in range(10):  # the test ring keeps 6 frames, so frame 0 is overwritten
                write(writers["left"], number, jpeg(), arrival_ns=1_000_000_000 + number)
            requests.put(ProcessFrameNumberMessage(frame_number=0))
            requests.put(ProcessFrameNumberMessage(frame_number=9))
            worker = threading.Thread(target=CameraNode._run, kwargs=dict(
                camera_id="left", ipc=self.ipc, config=CameraNodeConfig(charuco_tracking_enabled=False),
                process_frame_number_sub=requests, pipeline_config_sub=configs, camera_output_pub=outputs,
                timing_pub=timings, shutdown_self_flag=stop, ring_info=ring_infos["left"]))
            worker.start()
            try:
                dropped, frame = outputs.get(timeout=5), outputs.get(timeout=5)
            finally:
                stop.value = True
                worker.join(timeout=5)
        self.assertEqual((dropped.frame_number, dropped.dropped, dropped.capture_timestamp_ns), (0, True, None))
        self.assertEqual((frame.frame_number, frame.dropped, frame.capture_timestamp_ns), (9, False, 1_000_000_009))
        self.assertTrue(self.ipc.should_continue)

    def test_aggregator_discards_a_dropped_frame_counts_it_and_requests_the_newest_frame(self) -> None:
        camera_ids = ["a", "b", "c"]
        requests, outputs, results, skeletons, configs, calibrations, timings, resets = self.queues(8)
        consumed = multiprocessing.Event()
        consumed.set()
        stop = multiprocessing.Value("b", False)
        config = RealtimePipelineConfig(camera_node_config={"charuco_tracking_enabled": False,
                                                            "skeleton_tracking_enabled": False})
        failures: list[Exception] = []

        def output(camera_id: str, number: int, **fields) -> CameraNodeOutputMessage:
            return CameraNodeOutputMessage(camera_id=camera_id, frame_number=number, **fields)

        with jpeg_rings(camera_ids) as (_, writers, ring_infos):
            for writer in writers.values():
                write(writer, 5, jpeg())

            def run() -> None:
                try:
                    RealtimeAggregatorNode._run(
                        pipeline_config=config, camera_group_id="group", camera_ids=camera_ids, ipc=self.ipc,
                        shutdown_self_flag=stop, ring_infos=ring_infos, camera_node_sub=outputs,
                        skeleton_inference_sub=skeletons, pipeline_config_sub=configs,
                        calibration_update_pub=calibrations, process_frame_number_pub=requests,
                        aggregation_output_pub=results, timing_pub=timings, timing_sub=None,
                        result_ready_event=multiprocessing.Event(), result_consumed_event=consumed,
                        skeleton_fitter_reset_sub=resets)
                except Exception as error:
                    failures.append(error)

            worker = threading.Thread(target=run)
            with self.assertLogs("freemocap.core.pipeline.realtime.realtime_aggregator_node", "WARNING") as logs:
                worker.start()
                try:
                    self.assertEqual(requests.get(timeout=10).frame_number, 5)
                    for number in (6, 7):
                        for writer in writers.values():
                            write(writer, number, jpeg())
                    # b answers frame 5, a drops it, then the answer of c for frame 5 comes late.
                    outputs.put(output("b", 5, capture_timestamp_s=1.0))
                    outputs.put(output("a", 5, dropped=True))
                    outputs.put(output("c", 5, capture_timestamp_s=1.0))
                    self.assertEqual(requests.get(timeout=5).frame_number, 7)  # the newest, not 6
                    for camera_id in camera_ids:
                        outputs.put(output(camera_id, 7, capture_timestamp_s=2.0))
                    result = results.get(timeout=10)
                finally:
                    stop.value = True
                    worker.join(timeout=10)
        self.assertEqual(failures, [])
        self.assertEqual(result.frame_number, 7)
        self.assertEqual({camera: message.frame_number for camera, message in result.camera_node_outputs.items()},
                         dict.fromkeys(camera_ids, 7))
        self.assertTrue(requests.empty())
        self.assertEqual(len(logs.records), 1)
        self.assertIn("1 frame(s) dropped", logs.output[0])


if __name__ == "__main__":
    unittest.main()

