"""The hands-only realtime pipeline: the rows of the output `hands`, the pairing of hands, the hand mapping and the stream.

The rules of the hands-only pipeline (ADR-J8XF):

- The realtime choice `mediapipe_hands` runs the built-in pipeline `mediapipe-hands-tasks@skellytracker` in the
  running mode `live`.
- freemocap holds its own hand type in `freemocap/core/tracking/tracked_hand.py`: `TrackedHand` (`track_id`,
  `handedness`, `keypoints`) and `HandsStageObservation`, a `StageObservation` with the field `hands`. The stage
  `hands` has `keypoints` None.
- `observations_from_results` makes one `TrackedHand` for each present row of the output `hands`, with the point
  names `{side}_hand/<name>`. A present row must have the side 0 or 1. Another side raises `ValueError`, and the run
  stops with that error. The side is not swapped.
- `load_hand_only_mapping(side)` takes the entries of that side from the shared hand file. The hand wrist
  `{side}_hand/wrist` is the carpal origin and replaces the body wrist in each CMC estimate. Each hand is one
  instance of the bundle `left_hand` or `right_hand` (`build_hand_bundles`).
- The pairing in `hand_observations.py` must not read a new local track id as a new hand. A camera-local id keeps
  its hand for `HISTORY_FRAMES` (10) frames after it was last seen. A group of views with a history keeps its hand
  first. A group with no history then takes the hand of its side that was seen last and is free in this frame. Only
  when no such hand is in the history, the group gets a new hand.
- The stream sends one tracker observation for each hand, with `tracker_id` `hand-<n>`, `handedness` and the edges
  of its side as `connection_groups`. A hand with a reconstruction also sends one model instance with the instance
  id `<n>`.
"""
from types import SimpleNamespace

import numpy as np
import pytest
from numpy.testing import assert_allclose

pytest.importorskip("skellytracker.core.pipelines")

from skellyforge.core.math.geometry.spatial_vectors import Point

from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
from freemocap.core.pipeline.realtime.hand_observations import HISTORY_FRAMES, HandAssociation
from freemocap.core.pipeline.realtime.temporal_pipeline import TemporalPipeline
from freemocap.core.reconstruction.coordinate_conventions import CALIBRATION_TO_RECONSTRUCTION
from freemocap.core.skeletons.tracked_skeleton_set import build_tracked_skeletons
from freemocap.core.streaming.message_composer import compose_messages
from freemocap.core.streaming.producers.producer_contexts import FrameContext, StreamContext
from freemocap.core.tasks.mocap.realtime_filtering.realtime_filter_config import RealtimeFilterConfig
from freemocap.core.tasks.mocap.tracker_mappings import hand_point_names, load_hand_only_mapping
from freemocap.core.tasks.triangulation.helpers.triangulation_config import TriangulationConfig
from freemocap.core.tracking import pipeline_runs
from freemocap.core.tracking.tracked_hand import HandsStageObservation
from freemocap.core.types.channel_kind import ChannelKind
from freemocap.pubsub.pubsub_topics import AggregationNodeOutputMessage
from freemocap.tests.calibration.test_calibration_state_latch import FITTING_CAMERAS, build_loaded_tracker
from freemocap.core.mapping.tracker_mapping_batch import map_tracker_frame

UNCALIBRATED = SimpleNamespace(is_applicable=lambda: False)


def _point_names() -> tuple[str, ...]:
    return tuple(pipeline_runs._output_schema("mediapipe_hands")[pipeline_runs.HANDS_OUTPUT]["point_names"])


def _hands_result(rows, *, xy_of=None, frame_index=3):
    """One camera's result as the run delivers it: 4 rows of `HandKeypoints`; a row is (side, track id) or None for padding."""
    from skellytracker.core.pipelines import HandKeypoints
    names = _point_names()
    rows = list(rows) + [None] * (4 - len(rows))
    present = np.array([row is not None for row in rows])
    xy, z = np.full((4, len(names), 2), np.nan), np.full((4, len(names)), np.nan)
    score, side, track_ids = np.zeros((4, len(names))), np.full(4, -1), np.full(4, -1)
    for index, row in enumerate(rows):
        if row is not None:
            side[index], track_ids[index] = row
            xy[index] = xy_of(index) if xy_of else np.stack([np.arange(len(names)) + 100.0 * index, np.arange(len(names)) + 0.5], axis=-1)
            z[index], score[index] = 0.25, 1.0
    value = HandKeypoints(point_names=names, xy=xy, score=score, groups=(), present=present,
                          instance_score=present.astype(float), z=z, side=side, track_ids=track_ids)
    return {pipeline_runs.HANDS_OUTPUT: value, "frame_index": frame_index, "image_width": 640, "image_height": 480}


def _observations(rows_by_camera, **kwargs):
    results = {camera: _hands_result(rows, **kwargs) for camera, rows in rows_by_camera.items()}
    return pipeline_runs.observations_from_results(results, {}, "mediapipe_hands")


def test_each_present_row_is_one_hand_with_its_side_and_local_track_id_and_padding_rows_are_skipped():
    observation = _observations({"0": [(1, 7), None, (0, 3)]})["0"]
    assert observation.frame_number == 3 and observation.image_size == (480, 640)
    stage = observation.stages[pipeline_runs.HANDS_OUTPUT]
    assert isinstance(stage, HandsStageObservation) and stage.keypoints is None
    assert [(hand.track_id, hand.handedness) for hand in stage.hands] == [(7, "right"), (3, "left")]
    right, left = stage.hands
    # The side is not swapped, and each name carries it.
    assert right.keypoints.names == hand_point_names("right") and right.keypoints.names[0] == "right_hand/wrist"
    assert left.keypoints.names == hand_point_names("left")
    assert_allclose(right.keypoints.xyz[:, 2], 0.25)
    assert_allclose(right.keypoints.xyz[1, :2], [1.0, 1.5])
    assert_allclose(left.keypoints.xyz[1, :2], [201.0, 1.5])
    assert_allclose(left.keypoints.visibility, 1.0)


def test_a_present_row_without_a_side_is_refused():
    with pytest.raises(ValueError, match="side -1"):
        _observations({"0": [(-1, 4)]})


def test_the_point_names_and_edges_of_both_sides_come_from_the_run_schema():
    names, edges = pipeline_runs.detector_point_names("mediapipe_hands"), pipeline_runs.detector_connections("mediapipe_hands")
    assert len(names) == 42 and names[:2] == ("left_hand/wrist", "left_hand/thumb_cmc") and "right_hand/pinky_tip" in names
    assert len(edges) == 2 * len(pipeline_runs._output_schema("mediapipe_hands")["hands"]["edges"])
    assert all(a in names and b in names and a.split("/")[0] == b.split("/")[0] for a, b in edges)
    assert pipeline_runs.detector_box_stages("mediapipe_hands") == ()
    assert not pipeline_runs.detector_takes_execution_provider("mediapipe_hands")


def _pair(association, rows):
    output = association.update(_observations({"cam": rows}), UNCALIBRATED, None, 5.0, False, single_camera=True)
    return {(hand.handedness, hand.views["cam"].track_id): hand.track_id for hand in output}


def test_a_new_local_track_id_is_not_a_new_hand():
    association = HandAssociation()
    assert _pair(association, [(1, 7)]) == {("right", 7): 0}
    # skellytracker's track broke: the same right hand comes back with a new local id.
    assert _pair(association, [(1, 8)]) == {("right", 8): 0}
    assert _pair(association, [(1, 8), (0, 9)]) == {("right", 8): 0, ("left", 9): 1}
    # A second right hand while the first keeps its track is a new hand.
    assert _pair(association, [(1, 8), (0, 9), (1, 20)]) == {("right", 8): 0, ("left", 9): 1, ("right", 20): 2}
    # The tracks of the second right hand and of the left hand break together: each keeps its hand by its side.
    assert _pair(association, [(1, 8), (1, 21), (0, 22)]) == {("right", 8): 0, ("right", 21): 2, ("left", 22): 1}


def test_a_hand_that_was_away_longer_than_the_history_is_a_new_hand():
    association = HandAssociation()
    assert _pair(association, [(0, 5)]) == {("left", 5): 0}
    for _ in range(HISTORY_FRAMES + 1):
        assert _pair(association, []) == {}
    assert _pair(association, [(0, 6)]) == {("left", 6): 1}


def test_the_hand_only_mapping_takes_the_hand_wrist_as_carpal_origin_and_cmc_origin():
    for side in ("left", "right"):
        mapping = load_hand_only_mapping(side)
        assert set(mapping.tracker_names) == set(hand_point_names(side))
        names = hand_point_names(side)
        positions = dict(zip(names, np.random.default_rng(3).uniform(-50, 50, (len(names), 3)) + [0, 0, 1000]))
        landmarks = map_tracker_frame(mapping, tracker_positions=positions)
        assert_allclose(landmarks[f"{side}_carpal_origin"], positions[f"{side}_hand/wrist"])
        assert_allclose(landmarks[f"{side}_thumb_cmc"], positions[f"{side}_hand/thumb_cmc"])
        assert {f"{side}_{finger}_cmc" for finger in ("index", "middle", "ring", "pinky")} <= landmarks.keys()
        assert not any(name.startswith(("left_", "right_")) and not name.startswith(f"{side}_") for name in landmarks)
    with pytest.raises(ValueError):
        load_hand_only_mapping("both")


def test_fake_tracker_results_pass_the_realtime_path_to_one_tracker_observation_for_each_hand():
    """Rows -> image filter -> pairing across three bound cameras -> triangulation -> stream message."""
    calibration = build_loaded_tracker()
    calibration.bind_live_cameras(live_camera_indices=FITTING_CAMERAS)
    template = np.random.default_rng(17).uniform(0, 80, (21, 3))
    world = [template + [50, 100, 2400], template + [-300, -150, 2000]]
    projected = [calibration.triangulator.project(points) for points in world]
    filters = TemporalPipeline(RealtimeFilterConfig())
    observations = {}
    for camera, view in FITTING_CAMERAS.items():
        # Each camera has its own local ids, and the row order differs between cameras.
        rows = [(1, 10 + view), (0, 30 - view)] if view % 2 else [(0, 30 - view), (1, 10 + view)]
        sides = [row[0] for row in rows]
        result = _observations({camera: rows}, xy_of=lambda index: projected[sides[index] == 0][view])[camera]
        observations[camera] = filters.image_observation(camera_id=camera, observation=result, timestamp_s=1.0,
                                                         confidence_threshold=0.4)
    hands = HandAssociation().update(observations, calibration, TriangulationConfig(), 5.0, True)
    assert sorted((hand.handedness, len(hand.views)) for hand in hands) == [("left", 3), ("right", 3)]
    for hand in hands:
        expected = CALIBRATION_TO_RECONSTRUCTION.convert_point(
            point=Point.from_prevalidated_array(array=world[hand.handedness == "left"])).array
        assert_allclose(hand.xyz, expected, atol=1e-6)

    bundles = build_tracked_skeletons(camera_node_config=CameraNodeConfig(detector_type="mediapipe_hands",
                                                                          charuco_tracking_enabled=False))
    composition = compose_messages(StreamContext(skeletons=bundles, camera_ids=tuple(FITTING_CAMERAS), pipeline_live=True))
    frame = composition.compose_frame_message(FrameContext(frame_number=0, timestamp=0.0,
        aggregator_output=AggregationNodeOutputMessage(hand_observations=hands)))
    assert [model.model_id for model in frame.models] == ["left_hand", "right_hand"]
    assert frame.instances == ()  # no reconstruction this frame, so no instance
    by_side = {tracker.handedness: tracker for tracker in frame.trackers}
    assert set(by_side) == {"left", "right"}
    for side, tracker in by_side.items():
        hand = next(hand for hand in hands if hand.handedness == side)
        assert tracker.tracker_id == hand.tracker_id and tracker.model_id == f"{side}_hand"
        assert tracker.connection_groups[0].pairs == next(b for b in bundles if b.model_id == f"{side}_hand").tracker_connections
        message = tracker.to_cbor_message()
        assert message["handedness"] == side and message["tracker_id"].startswith("hand-")
        overlays = [block for block in tracker.channels if block.kind == ChannelKind.OVERLAY_2D]
        assert [block.camera_id for block in overlays] == list(FITTING_CAMERAS)
        assert overlays[0].names[0] == f"{side}_hand/wrist"
        points = next(block for block in tracker.channels if block.kind == ChannelKind.KEYPOINTS_3D)
        assert_allclose(np.frombuffer(points.data, dtype="<f4").reshape(21, 3), hand.xyz, rtol=1e-6)


def test_a_real_hands_only_run_in_live_mode_gives_a_hands_stage_with_no_hand_on_an_empty_image():
    from skellytracker.core.pipelines import Frame
    run, record = pipeline_runs.start_detector_run(detector_type="mediapipe_hands", camera_ids=["0"], running_mode="live")
    with run:
        results = run.process_batch({"0": Frame(np.zeros((48, 64, 3), np.uint8), frame_index=2, timestamp_ms=5.0)})
        observations = pipeline_runs.observations_from_results(results, run.output_schema, "mediapipe_hands")
    assert record["running_mode"] == "live" and record["execution"]["requested"] is None
    assert observations["0"].stages[pipeline_runs.HANDS_OUTPUT].hands == ()
    assert observations["0"].frame_number == 2 and observations["0"].image_size == (48, 64)
