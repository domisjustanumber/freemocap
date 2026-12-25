"""The settings of a pipeline selection, and the board stage that runs beside a pipeline."""
from types import SimpleNamespace

import pytest
from pydantic import ValidationError
from skellytracker.core.detectors.keypoint_detectors.charuco import CharucoBoardDefinition
from skellytracker.core.pipelines import list_pipeline_offers, open_pipeline_for_edit, save_pipeline

from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
from freemocap.core.tracking.pipeline_tracker import PipelineSelection, PipelineTracker


@pytest.fixture(autouse=True)
def user_root(monkeypatch, tmp_path):
    """The folder of the user in these tests. A test must not write in the real one."""
    monkeypatch.setenv("SKELLYTRACKER_USER_ROOT", str(tmp_path / "models"))
    return tmp_path / "models"


def key_with(layout: str) -> str:
    return next(offer.key for offer in list_pipeline_offers() if offer.layout and offer.layout.preset == layout)


def test_the_selected_pipeline_sets_the_detector_type_and_the_config_keeps_its_contents():
    selection = PipelineSelection(pipeline=key_with("mediapipe"))
    for config in (CameraNodeConfig(tracking_pipeline=selection), PosthocMocapPipelineConfig(trackingPipeline=selection)):
        assert config.detector_type == "mediapipe"
        assert config.tracking_pipeline.used.config["pipeline_id"] == selection.pipeline.partition("@")[0]
        assert type(config).model_validate(config.model_dump(round_trip=True)) == config
    assert CameraNodeConfig(tracking_pipeline=selection).skeleton_settings != CameraNodeConfig(detector_type="mediapipe").skeleton_settings


def test_no_choice_is_the_default_of_skellytracker():
    default = next(offer for offer in list_pipeline_offers() if offer.is_default)
    assert CameraNodeConfig(tracking_pipeline=PipelineSelection()).tracking_pipeline.pipeline == default.key


def test_a_recording_cannot_use_a_pipeline_that_finds_no_body():
    with pytest.raises(ValidationError, match="finds no body, so it is for realtime tracking only"):
        PosthocMocapPipelineConfig(trackingPipeline=PipelineSelection(pipeline=key_with("mediapipe_hands")))


def test_a_pipeline_that_is_gone_is_refused_and_nothing_takes_its_place():
    with pytest.raises(ValidationError, match="mine@user is not on this computer"):
        CameraNodeConfig(tracking_pipeline=PipelineSelection(pipeline="mine@user"))


def test_a_new_choice_replaces_the_contents_of_the_pipeline_that_ran_before():
    ran = PipelineSelection().resolved()
    hands = key_with("mediapipe_hands")
    assert PipelineSelection(**{**ran.model_dump(), "pipeline": hands}).resolved().used.key == hands


def test_a_save_of_the_running_pipeline_waits_for_the_next_start():
    config = open_pipeline_for_edit(key_with("rtmpose")).config
    first = save_pipeline(config)
    running = CameraNodeConfig(tracking_pipeline=PipelineSelection(pipeline=first.key))
    save_pipeline({**config, "name": "Newer"}, replaces=first.sha256)
    changed = CameraNodeConfig(tracking_pipeline=PipelineSelection(pipeline=first.key, confidence_threshold=0.3))
    assert changed.tracking_pipeline.used.name == "Newer"
    kept = changed.with_running_pipeline(running)
    assert kept.tracking_pipeline.used == running.tracking_pipeline.used and kept.tracking_pipeline.confidence_threshold == 0.3
    other = CameraNodeConfig(tracking_pipeline=PipelineSelection())
    assert other.with_running_pipeline(running) == other


def test_the_tracker_runs_the_recorded_contents_and_shows_the_note_with_the_next_step(monkeypatch):
    import skellytracker.core.pipelines as pipelines
    started = []

    def start(config, **options):
        started.append((config, options))
        return SimpleNamespace(models={"body": {"execution_provider": "cpu"}}), SimpleNamespace(note="It is stopped.", warning=None, remedy="check")

    monkeypatch.setattr(pipelines, "start_pipeline_for_user", start)
    config = open_pipeline_for_edit(key_with("rtmpose")).config
    saved = save_pipeline(config)
    selection = PipelineSelection(pipeline=saved.key, precision="fp32").resolved()
    (saved.path).unlink()
    tracker = PipelineTracker(selection=selection, camera_ids=("0",), live=True)
    assert started[0][0].pipeline_id == config["pipeline_id"] and started[0][1]["precision"] == "fp32"
    assert tracker.provider_status[0].note == "It is stopped. You can check it again in the 2D tracking settings."


def test_the_board_tracker_of_skellytracker_checks_a_frame_before_the_pipeline_call(monkeypatch):
    import threading

    import numpy as np
    import skellytracker.core.pipelines as pipelines
    from skellytracker.core.detectors.keypoint_detectors.charuco import CharucoBoardDetection

    import freemocap.core.tracking.pipeline_tracker as module
    from freemocap.core.tracking.pipeline_tracker import BoardTracking

    board = CharucoBoardDefinition.create_letter_size_5x3()
    with_board = board.cv2_board.generateImage((600, 360), marginSize=30)
    blank = np.full_like(with_board, 255)
    calls = []

    def pose_call(frames):
        calls.append(("pose", threading.get_ident()))
        return dict.fromkeys(frames)

    run = SimpleNamespace(models={}, running_mode="video", camera_ids=["0", "1"], close=lambda: None, process_batch=pose_call)
    monkeypatch.setattr(pipelines, "start_pipeline_for_user", lambda config, **options: (run, None))
    monkeypatch.setattr(module, "stages_from_result", lambda *arguments: {})
    tracker = PipelineTracker(selection=PipelineSelection(pipeline=key_with("rtmpose")).resolved(), camera_ids=("0", "1"),
                              live=False, board_tracking=BoardTracking(board=None, detection=CharucoBoardDetection.IN_VIEW))
    board_check = tracker._board_tracker.process
    monkeypatch.setattr(tracker._board_tracker, "process",
                        lambda **arguments: (calls.append(("board", threading.get_ident())), board_check(**arguments))[1])
    try:
        first, _ = tracker.process_batch(images={"0": blank, "1": blank}, frame_number=0, states={}, timestamp_ms=0)
        waiting, _ = tracker.process_batch(images={"0": with_board, "1": blank}, frame_number=1, states={}, timestamp_ms=10)
        found, _ = tracker.process_batch(images={"0": with_board, "1": blank}, frame_number=2, states={}, timestamp_ms=40)
    finally:
        tracker.close()
    assert "charuco" not in first["0"].stages and "charuco" not in waiting["0"].stages
    assert found["0"].stages["charuco"].keypoints.n_valid > 0
    assert found["1"].stages["charuco"].keypoints.n_valid == 0
    box = found["1"].stages["charuco"].bounding_boxes[0]
    assert (box.x1, box.y1, box.x2, box.y2, box.confidence) == (0, 0, 600, 360, 1)
    assert tracker.named_board == board
    # At the same time as the pipeline call, the pose results changed from run to run (ADR-DSB2).
    assert [name for name, _ in calls] == ["board", "pose"] * 3
    assert len({thread for _, thread in calls}) == 1
