"""3D uses the cameras that the calibration describes and ignores the other cameras (ADR-W99Y).

The rules that these tests check:

- Live: a binding by exact id, by camera_key or by index stays total, as before. A partial binding is made only by
  camera_key. When the key of a live camera is a camera_key of the calibration, only keys bind: the index pass does
  not run. Two or more live cameras bound by key give an applicable binding. Each other live camera is ignored (it
  binds to no calibration camera), and the reason names it. With fewer than two, nothing binds: live is 2D only.
- Live: triangulation uses only the bound cameras. The geometry matcher does not run for a partial binding.
- Post-hoc: when a recorded camera has a camera_key of the calibration, 3D uses only the recorded cameras whose key
  the calibration holds, with their calibration cameras, and ignores the others. With fewer than two such cameras the
  run stops with a text that names the cameras. With no key match, each recorded camera needs a calibration camera
  (the geometry matching), as before.
- An ignored camera is still recorded, tracked and saved in 2D. Triangulation and its reprojection diagnostics use
  only the calibrated cameras. The saved data file holds the camera geometry of the calibrated cameras only, so
  playback and the Blender add-on show only their capture cameras. A geometry with fewer cameras than videos must name
  each of its cameras by camera_key.
- Messages: live, the binding reason names the ignored cameras, the server logs it one time for each camera set, and
  each frame gives `match_kind` `unmatched` for an ignored camera (the calibration panel text is in
  calibration-warnings.test.ts). Post-hoc, the run logs a warning, and the operation
  "match_and_triangulate" gives the text of `ignored_cameras_notice`.
"""

from dataclasses import replace
from pathlib import Path

import numpy as np
import pytest
from skellytracker.core.data_primitives.keypoints import Keypoints
from skellytracker.core.data_primitives.observation import Observation, StageObservation
from skellytracker.core.detectors.calibration import CharucoBoardDefinition

from freemocap.core.pipeline.dataflow.recording_processing import ignored_cameras_notice
from freemocap.core.recording.result_processing.observation_inputs import geometry_by_source
from freemocap.core.reconstruction.posthoc_reconstruction import triangulate_observation_buffers
from freemocap.core.reconstruction.posthoc_timing import PosthocTimingReport
from freemocap.core.tasks.calibration.camera_matching.live_matching import LiveGeometryMatcher
from freemocap.core.tasks.calibration.shared.calibration_camera_binding import (
    CalibrationMatchKind,
    bind_calibration_to_live_cameras,
    live_camera_key,
)
from freemocap.core.tasks.calibration.shared.calibration_result import CalibrationResult
from freemocap.core.tasks.calibration.shared.calibration_state import CalibrationStateTracker
from freemocap.core.tracking.observation_buffer import ObservationBuffer
from freemocap.tests.calibration.test_matching_fitness import camera_rig, observations
from freemocap.tests.calibration.test_posthoc_matching import recorded_request

# The sources of `recorded_request` see the rig cameras 2, 0 and 1. All rig cameras are the same model.
SOURCE_CAMERA = {"renamed 9.mp4": 2, "other.mov": 0, "camera 12.avi": 1}
LIVE = ("live-a", "live-b", "live-c")


def keyed_request(calibrated: tuple[int, ...]):
    """The recorded request with a camera_key on each video, and a calibration of only the `calibrated` rig cameras."""
    request = recorded_request()
    videos = {source: video.model_copy(update={"camera_key": f"key-{SOURCE_CAMERA[source]}"}) for source, video in request.videos.items()}
    cameras = tuple(camera.model_copy(update={"camera_key": f"key-{index}"}) for index, camera in enumerate(request.cameras)
                    if index in calibrated)
    return replace(request, videos=videos, cameras=cameras)


def triangulate(request, geometry):
    buffers = {source: ObservationBuffer() for source in geometry}
    for frame in request.frames:
        for source in geometry:
            buffers[source].add_observation(frame[source])
    return triangulate_observation_buffers(observation_buffers=buffers, camera_geometry=geometry,
                                           triangulation_config=None, max_reprojection_error_px=None,
                                           timing=PosthocTimingReport())


def test_posthoc_three_in_use_and_two_calibrated_gives_3d_of_the_two():
    request = keyed_request(calibrated=(0, 1))
    geometry = request.resolve(result=request.evaluate())
    assert {source: camera.id for source, camera in geometry.items()} == {"other.mov": "camera 0",
                                                                         "camera 12.avi": "camera 1"}
    only_two = replace(request, frames=[{source: frame[source] for source in geometry} for frame in request.frames],
                       videos={source: request.videos[source] for source in geometry})
    alone = triangulate(only_two, only_two.resolve(result=only_two.evaluate()))
    used = triangulate(request, geometry)
    assert used.sources == ("other.mov", "camera 12.avi")
    np.testing.assert_array_equal(used.reconstruction.points_3d, alone.reconstruction.points_3d)
    assert np.isfinite(used.reconstruction.points_3d).all()


def test_posthoc_two_in_use_with_only_one_calibrated_is_refused_with_the_camera_names():
    request = keyed_request(calibrated=(0, 2))
    two = replace(request, videos={source: request.videos[source] for source in ("other.mov", "camera 12.avi")},
                  frames=[{source: frame[source] for source in ("other.mov", "camera 12.avi")} for frame in request.frames])
    with pytest.raises(ValueError) as raised:
        two.evaluate()
    message = str(raised.value)
    assert "Only 1 of the recorded cameras (other.mov) is in the calibration" in message
    assert "recorded cameras: other.mov, camera 12.avi" in message and "calibration cameras: camera 0, camera 2" in message
    assert "at least two calibrated cameras" in message


def test_posthoc_foreign_calibration_is_refused():
    request = replace(keyed_request(calibrated=(0, 1)), cameras=tuple(
        camera.model_copy(update={"camera_key": f"other-{index}"}) for index, camera in enumerate(camera_rig()[:2])))
    with pytest.raises(ValueError, match="needs a calibration camera for each recorded camera"):
        request.evaluate()


def test_posthoc_two_cameras_of_the_same_model_take_the_calibration_camera_of_their_key():
    request = keyed_request(calibrated=(0, 1, 2))
    geometry = request.resolve(result=request.evaluate())
    assert {source: camera.id for source, camera in geometry.items()} == {
        source: f"camera {index}" for source, index in SOURCE_CAMERA.items()}


def test_saved_geometry_of_fewer_cameras_than_videos_names_its_cameras_by_key():
    request = keyed_request(calibrated=(0, 1))
    assert geometry_by_source(videos=request.videos, geometry=request.cameras) == {
        "other.mov": request.cameras[0], "camera 12.avi": request.cameras[1]}
    full = recorded_request()
    assert geometry_by_source(videos=full.videos, geometry=full.cameras) == dict(zip(full.videos, full.cameras))
    with pytest.raises(ValueError, match="camera_key"):
        geometry_by_source(videos=full.videos, geometry=full.cameras[:2])


def keyed_rig(calibrated: tuple[int, ...]):
    """Rig camera i belongs to live camera LIVE[i]; the calibration holds the `calibrated` cameras."""
    return [camera.model_copy(update={"camera_key": live_camera_key(LIVE[index])}) for index, camera in enumerate(camera_rig())
            if index in calibrated]


def test_live_three_in_use_and_two_calibrated_binds_the_two_by_key_and_names_the_third():
    binding = bind_calibration_to_live_cameras(calibration_cameras=keyed_rig((0, 1)),
                                               live_camera_indices={"live-a": 0, "live-b": 1, "live-c": 2})
    assert binding.applicable and binding.kind is CalibrationMatchKind.EXACT
    assert {live: None if model is None else model.id for live, model in binding.by_live_id.items()} == {
        "live-a": "camera 0", "live-b": "camera 1", "live-c": None}
    assert "live-c" in binding.reason and "ignored" in binding.reason


def test_live_two_in_use_with_only_one_calibrated_does_not_bind_even_when_the_index_fits():
    # The index pass would bind live-c to camera 2 here: index 2 is free in the calibration.
    binding = bind_calibration_to_live_cameras(calibration_cameras=keyed_rig((0, 2))[:1] + [
        camera_rig()[2].model_copy(update={"camera_key": "key-of-another-camera"})],
        live_camera_indices={"live-a": 0, "live-c": 2})
    assert not binding.applicable and binding.kind is CalibrationMatchKind.UNMATCHED
    assert all(model is None for model in binding.by_live_id.values())
    assert "live-a" in binding.reason


def test_live_foreign_calibration_is_refused():
    foreign = [camera.model_copy(update={"camera_key": f"other-{index}"}) for index, camera in enumerate(camera_rig()[:2])]
    binding = bind_calibration_to_live_cameras(calibration_cameras=foreign,
                                               live_camera_indices={"live-a": 0, "live-b": 1, "live-c": 2})
    assert not binding.applicable


def test_live_calibration_with_more_cameras_than_in_use_binds_as_before():
    binding = bind_calibration_to_live_cameras(calibration_cameras=keyed_rig((0, 1, 2)),
                                               live_camera_indices={"live-a": 0, "live-b": 1})
    assert binding.applicable and binding.kind is CalibrationMatchKind.EXACT
    assert {live: model.id for live, model in binding.by_live_id.items()} == {"live-a": "camera 0", "live-b": "camera 1"}


def live_tracker(tmp_path: Path, calibrated: tuple[int, ...], live: tuple[str, ...]) -> CalibrationStateTracker:
    path = tmp_path / f"calibration-{len(live)}.toml"
    CalibrationResult(
        cameras=keyed_rig(calibrated), board=CharucoBoardDefinition.create_letter_size_5x3(),
        reprojection_error_px=0.0, initial_cost=0.0, final_cost=0.0, n_iterations=0, time_seconds=0.0,
        n_observations_used=120, n_observations_rejected=0,
    ).save_toml(path=path)
    tracker = CalibrationStateTracker.create_and_try_load(calibration_toml_path=path)
    tracker.bind_live_cameras(live_camera_indices={camera: LIVE.index(camera) for camera in live})
    return tracker


def live_frame(frame: int, live: tuple[str, ...]) -> dict[str, Observation]:
    pixels = observations(camera_rig())
    names = tuple(f"point {index}" for index in range(pixels.shape[2]))
    return {camera: Observation(frame_number=frame, image_size=(720, 1280), stages={"subject": StageObservation(
        name="subject", keypoints=Keypoints(names=names, visibility=np.ones(len(names)), xyz=np.column_stack(
            (pixels[LIVE.index(camera), frame], np.zeros(len(names))))))}) for camera in live}


def test_live_triangulation_uses_only_the_bound_cameras(tmp_path):
    three = live_tracker(tmp_path, calibrated=(0, 1), live=LIVE)
    two = live_tracker(tmp_path, calibrated=(0, 1), live=LIVE[:2])
    used = three.try_angulate(frame_number=0, frame_observations_by_camera=live_frame(0, LIVE),
                              max_reprojection_error_px=10.0)
    alone = two.try_angulate(frame_number=0, frame_observations_by_camera=live_frame(0, LIVE[:2]),
                             max_reprojection_error_px=10.0)
    assert used is not None and used.diagnostics.source_ids == ("live-a", "live-b")
    np.testing.assert_array_equal(used.points.data_values, alone.points.data_values)
    assert used.points.entry_present.all()


def test_live_geometry_matching_does_not_run_for_a_partial_binding(tmp_path):
    tracker = live_tracker(tmp_path, calibrated=(0, 1), live=LIVE)
    matcher = LiveGeometryMatcher(calibration=tracker, camera_indices={camera: index for index, camera in enumerate(LIVE)})
    try:
        config = recorded_request().config
        for index in range(30):
            matcher.update(observations=live_frame(index % 12, LIVE), config=config, elapsed_seconds=float(index))
        assert tracker.is_applicable() and tracker.binding.kind is CalibrationMatchKind.EXACT
        assert tracker.binding.by_live_id["live-c"] is None
    finally:
        matcher.close()


def test_posthoc_notice_names_the_ignored_cameras():
    assert ignored_cameras_notice(("16252b",)) == (
        "Camera 16252b is not in the calibration: 3D uses the other cameras. Their 2D tracking is saved.")
    assert ignored_cameras_notice(("a", "b")).startswith("Cameras a, b are not in the calibration")
