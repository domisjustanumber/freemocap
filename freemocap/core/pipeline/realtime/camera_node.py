"""
RealtimeCameraNode: reads frames from its camera's frame ring, runs charuco detection,
publishes CameraNodeOutputMessages. Skeleton inference runs in the group's RealtimeSkeletonInferenceNode.

Runs indefinitely until shutdown. Responds to pipeline config updates
(toggling trackers, changing charuco board params, etc).
"""
from freemocap.core.tracking.charuco_detection import CHARUCO_STAGE, create_charuco_detector
from freemocap.core.tracking.charuco_detection import charuco_observation as board_observation
import logging
import queue
import time
from dataclasses import dataclass
from multiprocessing.sharedctypes import Synchronized

from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry
from skellycam.core.ipc.frame_ring import CameraRingInfo, FrameRingReader, ReadResult
from skellycam.core.types.type_overloads import CameraIdString, TopicSubscriptionQueue

from freemocap.core.pipeline.abcs.pipeline_ipc import PipelineIPC
from freemocap.core.pipeline.abcs.source_node_abc import SourceNode
from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
from freemocap.core.types.type_overloads import TopicPublicationQueue
from freemocap.core.pipeline.pipeline_stage_timer import PipelineStageTimer
from freemocap.core.pipeline.pipeline_timing_events import perf_counter_ns, span_event
from freemocap.core.pipeline.pipeline_timing_task_ids import camera_task_id
from freemocap.core.pipeline.realtime.frame_rings import read_group, upright_bgr
from freemocap.pubsub.pubsub_manager import PubSubTopicManager
from freemocap.pubsub.pubsub_topics import (
    ProcessFrameNumberTopic,
    PipelineConfigUpdateTopic,
    CameraNodeOutputTopic,
    PipelineConfigUpdateMessage,
    ProcessFrameNumberMessage,
    CameraNodeOutputMessage,
    PipelineTimingTopic,
)

import numpy as np
from skellyforge.core.data_tensors.channel_values import ChannelValues
from skellytracker.core.data_primitives.observation import Observation

logger = logging.getLogger(__name__)

_CHARUCO_MISS_SKIP_FRAMES = 10
"""After a frame where the board was not seen, skip charuco detection for this
many frames. One probe per window while the board is absent; a hit resumes
per-frame detection immediately."""


def _board_was_seen(observation: Observation | None) -> bool:
    """A board counts as seen when at least three corner positions are finite.

    Three non-collinear corners are the minimum a reconstruction can use, so the
    skip gate triggers exactly when the detector's output could not matter."""
    if observation is None:
        return False
    stage = observation.stages.get(CHARUCO_STAGE)
    keypoints = getattr(stage, "keypoints", None)
    if keypoints is None or keypoints.xyz is None or len(keypoints.xyz) == 0:
        return False
    return int(np.isfinite(keypoints.xyz).all(axis=1).sum()) >= 3


@dataclass
class CameraNode(SourceNode):
    camera_id: CameraIdString

    @classmethod
    def create(
            cls,
            *,
            camera_id: CameraIdString,
            ring_info: CameraRingInfo,
            worker_registry: WorkerRegistry,
            config: CameraNodeConfig,
            ipc: PipelineIPC,
            pubsub: PubSubTopicManager,
            log_pipeline_times: bool = False,
    ) -> "CameraNode":
        shutdown_self_flag, worker = cls._create_worker(
            owner_shutdown_flag=ipc.pipeline_shutdown_flag,
            worker_mode=config.worker_mode,
            target=cls._run,
            name=f"RealtimeCameraNode-{camera_id}",
            worker_registry=worker_registry,
            log_queue=ipc.ws_queue,
            kwargs=dict(
                camera_id=camera_id,
                ipc=ipc,
                config=config,
                ring_info=ring_info,
                log_pipeline_times=log_pipeline_times,
                process_frame_number_sub=pubsub.get_subscription(
                    ProcessFrameNumberTopic,
                ),
                pipeline_config_sub=pubsub.get_subscription(
                    PipelineConfigUpdateTopic,
                ),
                camera_output_pub=pubsub.get_publication_queue(
                    CameraNodeOutputTopic,
                ),
                timing_pub=pubsub.get_publication_queue(
                    PipelineTimingTopic,
                ),
            ),
        )
        return cls(
            camera_id=camera_id,
            shutdown_self_flag=shutdown_self_flag,
            worker=worker,
        )

    @staticmethod
    def _run(
            *,
            camera_id: CameraIdString,
            ipc: PipelineIPC,
            config: CameraNodeConfig,
            process_frame_number_sub: TopicSubscriptionQueue,
            pipeline_config_sub: TopicSubscriptionQueue,
            camera_output_pub: TopicPublicationQueue,
            timing_pub: TopicPublicationQueue,
            shutdown_self_flag: Synchronized,
            ring_info: CameraRingInfo,
            log_pipeline_times: bool = False,
    ) -> None:
        logger.debug(f"RealtimeCameraNode [{camera_id}] initializing")
        reader = FrameRingReader.attach(ring_info.jpeg_ring_name)

        charuco_detector = None

        # After a miss, skip detection for `_CHARUCO_MISS_SKIP_FRAMES` frames.
        charuco_skip_until_frame_number = -1

        try:
            if config.charuco_tracking_enabled:
                charuco_detector = create_charuco_detector(config.charuco_board)

            timer = None
            if log_pipeline_times:
                timer = PipelineStageTimer(name=f"CameraNode-{camera_id}")

            logger.debug(f"RealtimeCameraNode [{camera_id}] entering main loop")
            while ipc.should_continue and not shutdown_self_flag.value:
                # ---- Handle config updates ----
                while True:
                    try:
                        update_msg: PipelineConfigUpdateMessage = pipeline_config_sub.get_nowait()
                    except queue.Empty:
                        break
                    new_config: CameraNodeConfig = update_msg.pipeline_config.camera_node_config
                    logger.debug(f"RealtimeCameraNode [{camera_id}] received config update")

                    if (new_config.charuco_tracking_enabled
                            and (new_config.charuco_board != config.charuco_board
                                 or new_config.charuco_tracking_enabled != config.charuco_tracking_enabled)):
                        if charuco_detector is not None:
                            charuco_detector.close()
                        charuco_detector = create_charuco_detector(new_config.charuco_board)
                        charuco_skip_until_frame_number = -1
                    elif not new_config.charuco_tracking_enabled:
                        if charuco_detector is not None:
                            charuco_detector.close()
                        charuco_detector = None

                    config = new_config

                # ---- Block until a frame request arrives (up to 5ms) ----
                try:
                    frame_msg: ProcessFrameNumberMessage = process_frame_number_sub.get(timeout=0.005)
                except queue.Empty:
                    continue
                except InterruptedError:
                    # Windows Ctrl+C interrupts the wait syscall during
                    # shutdown; re-check the loop condition.
                    continue
                read = read_group(reader, frame_msg.frame_number)
                if read.result is ReadResult.CLOSED:
                    logger.debug(f"RealtimeCameraNode [{camera_id}] frame ring closed, exiting")
                    break
                # The ring no longer has the frame: a late request, or this ring is far ahead (frame-ring.md 6.3).
                if read.result in (ReadResult.LAPPED, ReadResult.MISSING):
                    logger.debug(f"RealtimeCameraNode [{camera_id}]: group frame {frame_msg.frame_number} "
                                 f"read {read.result.name}, dropped")
                    camera_output_pub.put(CameraNodeOutputMessage(
                        camera_id=camera_id, frame_number=frame_msg.frame_number, dropped=True))
                    continue
                # A flagged or oversize frame has its times but no image (frame-ring.md 6.3).
                if read.result not in (ReadResult.OK, ReadResult.FLAGGED, ReadResult.OVERSIZE):
                    raise RuntimeError(f"RealtimeCameraNode [{camera_id}]: group frame {frame_msg.frame_number} "
                                       f"read {read.result.name}")
                actual_frame_number: int = frame_msg.frame_number  # the group frame; read.frame_number is the ring's
                # Decode only for a detection: a frame with no detection is never decoded here (owner, 2026-12-15).
                detect = (charuco_detector is not None and read.result is ReadResult.OK
                          and actual_frame_number > charuco_skip_until_frame_number)
                t_decode_ns = perf_counter_ns() if timer is not None and detect else 0
                image = upright_bgr(read) if detect else None
                if timer is not None and detect:
                    timer.record_task_event(span_event(
                        task_id=camera_task_id(frame_number=actual_frame_number, camera_id=camera_id,
                                               node_kind="camera", stage="frame_decode"),
                        stage="frame_decode", node_kind="camera", camera_id=camera_id,
                        frame_number=actual_frame_number, start_time_ns=t_decode_ns, end_time_ns=perf_counter_ns(),
                    ))
                charuco_observation = None
                t_frame_start = time.perf_counter() if timer is not None else 0.0

                if detect:
                    t0_ns = perf_counter_ns() if timer is not None else 0
                    charuco_observation = board_observation(charuco_detector, image, actual_frame_number)
                    if timer is not None:
                        timer.record_task_event(span_event(
                            task_id=camera_task_id(frame_number=actual_frame_number, camera_id=camera_id,
                                                   node_kind="camera", stage="charuco_detection"),
                            stage="charuco_detection", node_kind="camera", camera_id=camera_id,
                            frame_number=actual_frame_number, start_time_ns=t0_ns, end_time_ns=perf_counter_ns(),
                        ))

                    if not _board_was_seen(charuco_observation):
                        # Board not in view: skip the next N frames instead of
                        # paying full-frame detection every frame. A hit leaves
                        # the gate open for per-frame detection immediately.
                        charuco_skip_until_frame_number = (
                            actual_frame_number + _CHARUCO_MISS_SKIP_FRAMES
                        )

                if timer is not None:
                    timer.record("total_camera_node", (time.perf_counter() - t_frame_start) * 1e3)

                camera_output_pub.put(
                    CameraNodeOutputMessage(
                        camera_id=camera_id,
                        frame_number=actual_frame_number,
                        # SkellyCam's arrival time at the capture callback, on the perf_counter_ns clock.
                        capture_timestamp_s=read.arrival_ns / 1e9,
                        capture_timestamp_ns=read.arrival_ns,
                        charuco_observation=charuco_observation,
                        skeleton_observation=None,
                    ),
                )
                if timer is not None:
                    timer.maybe_flush(
                        publication_queue=timing_pub,
                        node_kind="camera",
                        camera_id=camera_id,
                    )

        except Exception as e:
            logger.exception(f"Exception in RealtimeCameraNode [{camera_id}]: {e}")
            ipc.shutdown_pipeline()
            raise
        finally:
            try:
                if charuco_detector is not None:
                    charuco_detector.close()
            finally:
                reader.close()
            logger.debug(f"RealtimeCameraNode [{camera_id}] exiting")
