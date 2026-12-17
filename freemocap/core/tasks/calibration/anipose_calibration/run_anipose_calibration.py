"""Run anipose-based camera calibration using shared CameraModel types throughout.

Accepts the shared CharucoBoardDefinition and returns a CalibrationResult.
"""

import logging
import time
from pathlib import Path

import numpy as np

from skellycam.core.recorders.videos.recording_info import RecordingInfo
from skellycam.core.types.type_overloads import CameraIdString
from skellytracker.core.data_primitives.observation import Observation
from skellytracker.core.detectors.calibration import CharucoBoardDefinition

from freemocap.system.recording_structure.recording_structure import RecordingStructure
from freemocap.core.pipeline.posthoc.video_group_helper import VideoMetadata
from freemocap.core.tasks.calibration.anipose_calibration.helpers.anipose_calibration_helpers import (
    pin_camera_zero_to_origin,
    set_charuco_board_as_groundplane,
)
from freemocap.core.tasks.calibration.anipose_calibration.helpers.bundle_adjust import (
    calibrate_cameras_from_rows,
)
from freemocap.core.tasks.calibration.shared.camera_intrinsics import CameraIntrinsics
from freemocap.core.tasks.calibration.shared.camera_extrinsics import CameraExtrinsics
from freemocap.core.tasks.calibration.shared.camera_model import CameraModel
from freemocap.core.tasks.calibration.shared.calibration_result import CalibrationResult
from freemocap.core.tasks.calibration.shared.calibration_transform import CalibrationTransform
from freemocap.core.tasks.calibration.charuco_board.charuco_observation_aggregator import CharucoObservationAggregator
from freemocap.core.tasks.calibration.shared.groundplane_alignment import GroundPlaneResult
from freemocap.core.tracking.observation_buffer import ObservationBuffer

logger = logging.getLogger(__name__)


def run_anipose_calibration(
    *,
    charuco_observations_by_frame: list[dict[CameraIdString, Observation]],
    board: CharucoBoardDefinition,
    video_metadata: dict[CameraIdString, VideoMetadata],
    recording_info: RecordingInfo,
    pin_camera_0_to_origin: bool = True,
    use_charuco_as_groundplane: bool = True,
    rng: np.random.Generator | None = None,
) -> tuple[CalibrationResult, GroundPlaneResult | None]:
    """Run anipose calibration from charuco observations; `rng` None keeps the global numpy generator."""
    t_start = time.perf_counter()

    cameras: list[CameraModel] = [
        CameraModel(
            id=camera_id,
            camera_key=video_meta.camera_key,
            index=camera_index,
            image_size=(video_meta.width, video_meta.height),
            intrinsics=CameraIntrinsics.from_image_size(
                width=video_meta.width, height=video_meta.height
            ),
            extrinsics=CameraExtrinsics.identity(),
        )
        for camera_index, (camera_id, video_meta) in enumerate(video_metadata.items())
    ]

    logger.info(
        f"Starting Anipose calibration with "
        f"{len(charuco_observations_by_frame)} frames of ChArUco observations"
    )

    charuco_observation_aggregator: CharucoObservationAggregator | None = None
    for charuco_observations_by_camera in charuco_observations_by_frame:
        if charuco_observation_aggregator is None:
            charuco_observation_aggregator = CharucoObservationAggregator.from_charuco_observation_payload(
                charuco_observations_by_camera=charuco_observations_by_camera,
                anipose_camera_ordering=[cam.id for cam in cameras],
            )
        else:
            charuco_observation_aggregator.add_observations(charuco_observations_by_camera)

    if charuco_observation_aggregator is None:
        raise ValueError("No ChArUco observations were provided for calibration")

    all_camera_rows = charuco_observation_aggregator.to_anipose_rows(
        n_corners=board.n_corners, board_def=board
    )
    logger.info(f"Aggregated ChArUco observations for {len(all_camera_rows)} cameras")

    error, merged, charuco_frame_numbers, left_out_cameras = calibrate_cameras_from_rows(
        cameras=cameras,
        all_rows=all_camera_rows,
        board=board,
        rng=rng,
    )
    cameras = [camera for camera in cameras if camera.id not in left_out_cameras]

    logger.info(f"Anipose calibration completed — error: {error}")

    if pin_camera_0_to_origin:
        cameras = pin_camera_zero_to_origin(cameras)
        logger.info("Pinned camera 0 to origin")

    ground_plane_result: GroundPlaneResult | None = None
    if use_charuco_as_groundplane:
        observation_buffers: dict[CameraIdString, ObservationBuffer] = {
            camera.id: ObservationBuffer()
            for camera in cameras
        }
        for charuco_observations_by_camera in charuco_observations_by_frame:
            for camera_id, buf in observation_buffers.items():
                buf.add_observation(charuco_observations_by_camera[camera_id])

        cameras, groundplane_success, ground_plane_result = set_charuco_board_as_groundplane(
            observation_buffers=observation_buffers,
            cameras=cameras,
            board=board,
            recording_folder_path=Path(RecordingStructure.from_recording_info(recording=recording_info).full_path),
        )
        if groundplane_success.success:
            logger.info("Successfully set ChArUco board as groundplane")
        else:
            logger.warning(f"Failed to set groundplane: {groundplane_success.error}")

    elapsed = time.perf_counter() - t_start

    result = CalibrationResult(
        cameras=cameras,
        board=board,
        reprojection_error_px=float(error),
        initial_cost=0.0,
        final_cost=float(error),
        n_iterations=0,
        time_seconds=elapsed,
        n_observations_used=len(charuco_frame_numbers) * len(cameras),
        n_observations_rejected=0,
        left_out_cameras=left_out_cameras,
        aligned=groundplane_success.success if use_charuco_as_groundplane else False,
        alignment_method=ground_plane_result.method if ground_plane_result is not None else None,
        alignment_recording_id=recording_info.recording_name if ground_plane_result is not None else None,
        alignment_result=ground_plane_result,
        transformation_history=(
            [CalibrationTransform.from_ground_plane(result=ground_plane_result)]
            if ground_plane_result is not None else []
        ),
    )
    return result, ground_plane_result
