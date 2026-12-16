"""A calibration leaves out a camera that sees too little of the board (ADR-GKX4).

The rules that these tests check:

- A recorded camera is left out of the calibration when it has no frame with at least 7 detected Charuco corners, when
  no frame gives it a board pose, or when it is not in the largest set of cameras that share board views (the pose
  graph must be connected). With two sets of the same size, the set with the first recorded camera stays.
- The other cameras are calibrated. Their numbers are the numbers of a calibration of only these cameras. The ChArUco
  ground plane uses only these cameras. All recorded cameras take part: the calibration reads no real-time switch.
- The calibration fails only when fewer than two cameras stay. The error names each left-out camera and its reason.
- The result and the saved TOML hold `left_out_cameras` (camera id -> reason). A camera that stays keeps its recorded
  `index`, so the index pass of the live binding cannot bind a left-out camera to the calibration of another camera.
- With no camera_key, the live binding stays all or nothing: a live set with the left-out camera does not bind, and the
  real-time pipeline gives 2D only. Post-hoc 3D of a recording that has a camera with no calibration camera stops with
  a text that names the cameras. With camera keys, 3D uses the calibrated cameras and ignores the others (ADR-W99Y,
  test_3d_ignores_uncalibrated_cameras.py).
"""

from dataclasses import replace
from pathlib import Path

import cv2
import numpy as np
import pytest
from skellycam.core.recorders.videos.recording_info import RecordingInfo
from skellytracker.core.data_primitives.keypoints import Keypoints
from skellytracker.core.data_primitives.observation import Observation, StageObservation
from skellytracker.core.detectors.calibration import CharucoBoardDefinition

from freemocap.core.pipeline.posthoc.video_group_helper import VideoMetadata
from freemocap.core.tasks.calibration.anipose_calibration.run_anipose_calibration import run_anipose_calibration
from freemocap.core.tasks.calibration.charuco_board.charuco_board_ops import get_object_points
from freemocap.core.tasks.calibration.shared.calibration_camera_binding import (
    CalibrationMatchKind,
    bind_calibration_to_live_cameras,
)
from freemocap.core.tasks.calibration.shared.calibration_recording_error import CalibrationRecordingError
from freemocap.core.tasks.calibration.shared.calibration_result import CalibrationResult
from freemocap.core.tasks.calibration.shared.loaded_calibration import LoadedCalibration
from freemocap.tests.calibration.test_posthoc_matching import recorded_request

BOARD = CharucoBoardDefinition(squares_x=5, squares_y=3, square_length_mm=100.0)
NAMES = tuple(f"CharucoCorner-{index}" for index in range(BOARD.n_corners))
CAMERA_MATRIX = np.array([[800.0, 0.0, 320.0], [0.0, 800.0, 240.0], [0.0, 0.0, 1.0]])
# Rodrigues rotation and translation (mm) of each camera; all three look at the board near the origin.
CAMERA_POSES = {"cam_a": ((0.0, 0.0, 0.0), (0.0, 0.0, 1500.0)),
                "cam_b": ((0.0, 0.5, 0.0), (-700.0, 0.0, 1400.0)),
                "cam_c": ((0.0, -0.5, 0.0), (700.0, 0.0, 1400.0))}
FRAMES = 30


def _board_pixels(camera: str, frame: int) -> np.ndarray:
    data = np.random.default_rng(frame)
    board_matrix = np.eye(4)
    board_matrix[:3, :3] = cv2.Rodrigues(data.normal(0, 0.35, 3))[0]
    board_matrix[:3, 3] = data.normal(0, 60, 3) + (-150.0, -50.0, 0.0)
    rotation, translation = CAMERA_POSES[camera]
    camera_matrix = np.eye(4)
    camera_matrix[:3, :3], camera_matrix[:3, 3] = cv2.Rodrigues(np.array(rotation))[0], translation
    in_camera = camera_matrix @ board_matrix
    projected, _ = cv2.projectPoints(get_object_points(BOARD), cv2.Rodrigues(in_camera[:3, :3])[0], in_camera[:3, 3],
                                     CAMERA_MATRIX, None)
    return projected.reshape(-1, 2) + data.normal(0, 0.3, (BOARD.n_corners, 2))


def _observation(camera: str, frame: int, seen: bool) -> Observation:
    xyz = np.full((BOARD.n_corners, 3), np.nan)
    if seen:
        xyz[:, :2], xyz[:, 2] = _board_pixels(camera, frame), 0.0
    return Observation(frame_number=frame, image_size=(480, 640), stages={"charuco": StageObservation(
        name="charuco", keypoints=Keypoints(names=NAMES, xyz=xyz, visibility=np.full(BOARD.n_corners, float(seen))))})


def _frames(cameras: tuple[str, ...], sees) -> list[dict[str, Observation]]:
    return [{camera: _observation(camera, frame, sees(camera, frame)) for camera in cameras} for frame in range(FRAMES)]


def _calibrate(frames: list[dict[str, Observation]], tmp_path: Path, groundplane: bool = False) -> CalibrationResult:
    videos = {camera: VideoMetadata(file_path=tmp_path / f"{camera}.mkv", width=640, height=480, fps=30.0,
                                    frame_count=FRAMES, fourcc="test", duration_seconds=1.0) for camera in frames[0]}
    result, _ = run_anipose_calibration(
        charuco_observations_by_frame=frames, board=BOARD, video_metadata=videos,
        recording_info=RecordingInfo(recording_directory=str(tmp_path), recording_name="calibration", mic_device_index=-1),
        use_charuco_as_groundplane=groundplane, rng=np.random.default_rng(0))
    return result


def _numbers(result: CalibrationResult) -> list[tuple]:
    return [(camera.id, *camera.intrinsics.to_camera_matrix().ravel(), *camera.intrinsics.to_dist_coeffs_5(),
             *camera.extrinsics.rodrigues_vector, *camera.extrinsics.translation) for camera in result.cameras]


def test_a_camera_with_no_board_is_left_out_and_the_others_equal_a_calibration_of_only_them(tmp_path):
    three = _calibrate(_frames(("cam_a", "cam_b", "cam_c"), lambda camera, frame: camera != "cam_c"), tmp_path)
    two = _calibrate(_frames(("cam_a", "cam_b"), lambda camera, frame: True), tmp_path)
    assert [camera.id for camera in three.cameras] == ["cam_a", "cam_b"]
    assert _numbers(three) == _numbers(two)
    assert three.reprojection_error_px == two.reprojection_error_px
    assert three.reprojection_error_px < 2.0
    assert list(three.left_out_cameras) == ["cam_c"]
    assert three.left_out_cameras["cam_c"] == "it never saw the board"
    assert two.left_out_cameras == {}


def test_the_charuco_ground_plane_uses_only_the_cameras_that_stay(tmp_path):
    result = _calibrate(_frames(("cam_c", "cam_a", "cam_b"), lambda camera, frame: camera != "cam_c"), tmp_path,
                        groundplane=True)
    assert [camera.id for camera in result.cameras] == ["cam_a", "cam_b"]
    assert list(result.left_out_cameras) == ["cam_c"]


def test_two_of_three_cameras_with_no_board_fail_with_a_text_that_names_them(tmp_path):
    with pytest.raises(CalibrationRecordingError) as raised:
        _calibrate(_frames(("cam_a", "cam_b", "cam_c"), lambda camera, frame: camera == "cam_b"), tmp_path)
    assert str(raised.value) == (
        "Calibration needs at least two cameras that see the board, and only camera cam_b can be used. "
        "Camera cam_a: it never saw the board. Camera cam_c: it never saw the board. "
        "Show the board to at least two cameras at the same time, and record again. "
        "If the cameras did see it, check the board settings.")


def test_a_camera_that_sees_the_board_but_shares_no_view_is_left_out(tmp_path):
    # cam_c sees the board only in the frames that cam_a and cam_b do not see.
    result = _calibrate(_frames(("cam_a", "cam_b", "cam_c"),
                                lambda camera, frame: (frame < 20) != (camera == "cam_c")), tmp_path)
    assert [camera.id for camera in result.cameras] == ["cam_a", "cam_b"]
    assert result.left_out_cameras["cam_c"] == "it never saw the board at the same time as cameras cam_a, cam_b"


def test_the_saved_file_keeps_the_left_out_cameras_and_the_recorded_index(tmp_path):
    result = _calibrate(_frames(("cam_c", "cam_a", "cam_b"), lambda camera, frame: camera != "cam_c"), tmp_path)
    assert [(camera.id, camera.index) for camera in result.cameras] == [("cam_a", 1), ("cam_b", 2)]
    path = tmp_path / "calibration.toml"
    result.save_toml(path)
    loaded = LoadedCalibration.from_path(path)
    assert loaded.metadata.left_out_cameras == result.left_out_cameras
    assert [(camera.id, camera.index) for camera in loaded.cameras] == [("cam_a", 1), ("cam_b", 2)]
    assert "left_out_cameras" in loaded.model_dump(mode="json")["metadata"]
    # The index pass: the left-out camera (index 0) has no calibration camera, so nothing binds.
    renamed = bind_calibration_to_live_cameras(calibration_cameras=loaded.cameras,
                                               live_camera_indices={"x": 0, "y": 1, "z": 2})
    assert not renamed.applicable
    kept_only = bind_calibration_to_live_cameras(calibration_cameras=loaded.cameras,
                                                 live_camera_indices={"y": 1, "z": 2})
    assert kept_only.kind is CalibrationMatchKind.INDEX
    assert {live: model.id for live, model in kept_only.by_live_id.items()} == {"y": "cam_a", "z": "cam_b"}


def test_posthoc_3d_of_a_recording_with_an_uncalibrated_camera_names_the_cameras():
    request = recorded_request()
    with pytest.raises(ValueError) as raised:
        replace(request, cameras=request.cameras[:2]).evaluate()
    message = str(raised.value)
    assert "The calibration has 2 cameras (camera 0, camera 1)" in message
    assert "the recording has 3 cameras (renamed 9.mp4, other.mov, camera 12.avi)" in message
