import numpy as np
from skellytracker.core.detectors.keypoint_detectors.charuco import CharucoBoardDefinition

from freemocap.core.pipeline.realtime import camera_node
from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig

BOARD = CharucoBoardDefinition.create_letter_size_5x3()
BOARD_IMAGE = BOARD.cv2_board.generateImage((840, 600), marginSize=30)
BLANK = np.full_like(BOARD_IMAGE, 255)


def checked_frames(*, frames_per_second: float, frame_count: int, board_from: int | None = None) -> list[int]:
    tracker = camera_node._build_board_tracker_from_config(CameraNodeConfig(charuco_board=BOARD), "camera")
    try:
        return [frame for frame in range(frame_count) if camera_node._board_observation(
            tracker, camera_id="camera", frame_number=frame, timestamp_ms=frame * 1000 / frames_per_second,
            image=BLANK if board_from is None or frame < board_from else BOARD_IMAGE) is not None]
    finally:
        tracker.close()


def test_the_live_board_search_waits_by_time_and_not_by_frame_count():
    assert checked_frames(frames_per_second=30, frame_count=30) == [0, 1, 3, 6, 10, 15, 21, 28]
    # At 200 fps the waits cover the same times, so they cover more frames.
    assert len(checked_frames(frames_per_second=200, frame_count=200)) == 8


def test_a_live_frame_with_the_board_gives_the_board_points_on_each_frame():
    tracker = camera_node._build_board_tracker_from_config(CameraNodeConfig(charuco_board=BOARD), "camera")
    try:
        observations = [camera_node._board_observation(
            tracker, camera_id="camera", image=BOARD_IMAGE, frame_number=frame, timestamp_ms=frame * 1000 / 30) for frame in range(5)]
    finally:
        tracker.close()
    assert all(observation.stages["charuco"].keypoints.n_valid >= 8 for observation in observations)
    assert [observation.frame_number for observation in observations] == [0, 1, 2, 3, 4]
    assert observations[0].image_size == (600, 840)
    # The box is the full image, as the legacy board stage gives it.
    box = observations[0].stages["charuco"].bounding_boxes[0]
    assert (box.x1, box.y1, box.x2, box.y2, box.confidence) == (0, 0, 840, 600, 1)


def test_the_legacy_tracker_keeps_its_board_detector_and_a_pipeline_gets_the_board_tracker():
    from skellytracker.core import Tracker
    from skellytracker.core.detectors.keypoint_detectors.charuco import CharucoBoardTracker

    from freemocap.core.tracking.pipeline_tracker import PipelineSelection
    legacy = CameraNodeConfig(charuco_board=BOARD)
    # A copy, because the validation of the settings looks for the pipeline on this computer.
    pipeline = legacy.model_copy(update={"tracking_pipeline": PipelineSelection(pipeline="any")})
    for config, kind in ((legacy, Tracker), (pipeline, CharucoBoardTracker)):
        detection = camera_node._build_board_detection(config, "camera")
        try:
            assert isinstance(detection, kind)
        finally:
            detection.close()
