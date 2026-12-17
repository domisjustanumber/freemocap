"""Failure cleanup must stay local to a pipeline, including dead workers.

`RealtimePipeline.failure` gives the message of a `ModelFilesAbsentError` in place of the exit code of the inference
node. The UI shows the `error` of `realtime_pipelines` as it is, with no button and no link (ADR-V7Y4).
When the rings of the camera group change, the pipeline stops and `failure` is `RINGS_CHANGED_STOP`: "Real-time
processing stopped because a camera was opened or closed. Start real-time processing again." (ADR-R5WP item 9,
ADR-0QFM).
Such a stop is not a failure: its `stop_cause` is `cameras_changed`, and the entry of the pipeline in `app_state`
carries it beside `error`. Each other end has a `stop_cause` of None. Both go when the camera group closes. A running
startup whose pipeline stopped for this cause ends `stopped` (task `cancelled`) with the phase `cameras_changed`, at
the next task snapshot; it does not wait forever for a frame. The owner agreed (Q236) (ADR-C1H1).
A running startup also ends `stopped` when its pipeline is gone: a person stopped it before its first frame.
"""
from types import SimpleNamespace
from unittest.mock import Mock, patch

import pytest

from freemocap.core.pipeline.inference_service import InferenceService
from freemocap.core.pipeline.realtime import realtime_pipeline as module


def test_filter_adjustments_survive_calibration_recording_mode():
    from freemocap.core.tasks.mocap.realtime_filtering.realtime_filter_config import RealtimeFilterConfig
    pipeline = object.__new__(module.RealtimePipeline)
    pipeline.id = 'filter-restore'
    pipeline.config = module.RealtimePipelineConfig()
    pipeline._pre_calibration_config = pipeline.config.model_copy(deep=True)
    pipeline._pre_calibration_config.camera_node_config.skeleton_tracking_enabled = True
    pipeline.config.camera_node_config.skeleton_tracking_enabled = False
    requested = RealtimeFilterConfig(gap_duration_s=0.5, segment_retention_s=0.5)
    pipeline.config.aggregator_config.realtime_filter_config = requested
    pipeline.skeleton_inference_node = None
    pipeline.pubsub = Mock()
    pipeline._calibration_update_pending = False
    pipeline.inference_service, pipeline.camera_group, pipeline.worker_registry, pipeline.ipc = Mock(), Mock(), Mock(), Mock()
    pipeline.camera_nodes = {'camera': Mock()}
    with patch.object(module.RealtimeSkeletonInferenceNode, 'create') as create:
        pipeline.exit_calibration_charuco_only_mode()
    create.return_value.start.assert_called_once()
    assert pipeline.config.camera_node_config.skeleton_tracking_enabled
    assert pipeline.config.aggregator_config.realtime_filter_config == requested
    assert pipeline._pre_calibration_config is None
    pipeline.pubsub.publish.assert_called_once()  # the realtime config update


def test_invalid_recording_timing_closes_replay_videos(tmp_path):
    from freemocap.tests.pipelines.mocks import mock_camera_group as replay
    (tmp_path / 'camera.mp4').touch()
    videos = Mock(spec=replay.VideoGroupHelper)
    videos.videos = {}
    videos.video_metadata_by_id = {}
    videos.frame_count = 1
    with patch.object(replay.VideoGroupHelper, 'from_video_paths', return_value=videos), \
         patch.object(replay, 'build_camera_configs_from_videos', return_value={}), \
         patch.object(replay.RecordingGroupTiming, 'resolve', side_effect=ValueError('invalid timing')):
        with pytest.raises(ValueError, match='invalid timing'):
            replay.MockCameraGroup.create(synchronized_videos_dir=str(tmp_path), global_kill_flag=Mock())
    videos.close.assert_called_once()

def node():
    result = Mock()
    result.is_alive = False
    return result


@pytest.mark.parametrize("failure_stage", ["camera", "aggregation"])
def test_construction_failure_releases_owned_resources(failure_stage):
    group = Mock(spec=module.CaptureGroup)
    group.id = "group"
    group.ipc = SimpleNamespace(global_kill_flag=Mock())
    group.configs = {"a": Mock(), "b": Mock()}
    group.ring_infos = {"a": Mock(), "b": Mock()}
    registry = Mock(spec=module.WorkerRegistry)
    registry.heartbeat_timestamp = Mock()
    service = Mock(spec=module.InferenceService)
    ipc, pubsub = Mock(), Mock()
    first, second = node(), node()
    config = module.RealtimePipelineConfig(camera_node_config={"skeleton_tracking_enabled": False})
    camera_results = [first, RuntimeError("construction failed")] if failure_stage == "camera" else [first, second]
    with patch.object(module.PipelineIPC, "create", return_value=ipc), \
         patch.object(module.PubSubTopicManager, "create", return_value=pubsub), \
         patch.object(module.CameraNode, "create", side_effect=camera_results), \
         patch.object(module.RealtimeAggregatorNode, "create", side_effect=RuntimeError("construction failed")):
        with pytest.raises(RuntimeError, match="construction failed"):
            module.RealtimePipeline.create(camera_group=group, worker_registry=registry,
                                           pipeline_config=config, inference_service=service)
    first.shutdown.assert_called_once()
    if failure_stage == "aggregation":
        second.shutdown.assert_called_once()
    ipc.shutdown_pipeline.assert_called_once()
    pubsub.close.assert_called_once()
    registry.shutdown_all.assert_not_called()
    assert not service.method_calls
    group.close_transport.assert_called_once()
    assert [call[0] for call in group.method_calls] == ["close_transport"]


def test_partial_start_failure_releases_nodes_without_stopping_shared_owners():
    pipeline = object.__new__(module.RealtimePipeline)
    pipeline.id = "test"
    pipeline.started = False
    pipeline.camera_group = Mock()
    pipeline.camera_group.id = "group"
    pipeline.camera_group.started = True
    pipeline.camera_nodes = {"a": node(), "b": node()}
    pipeline.camera_nodes["b"].start.side_effect = RuntimeError("start failed")
    pipeline.aggregation_node = node()
    pipeline.skeleton_inference_node = node()
    pipeline.charuco_recorder_node = None
    pipeline.ipc, pipeline.pubsub = Mock(), Mock()
    pipeline.inference_service, pipeline.worker_registry = Mock(), Mock()
    with pytest.raises(RuntimeError, match="start failed"):
        pipeline.start()
    for owned in [*pipeline.camera_nodes.values(), pipeline.aggregation_node, pipeline.skeleton_inference_node]:
        owned.shutdown.assert_called_once()
    pipeline.pubsub.close.assert_called_once()
    assert not pipeline.started
    assert not pipeline.inference_service.method_calls
    assert not pipeline.worker_registry.method_calls
    pipeline.camera_group.shutdown.assert_not_called()


def test_cleanup_attempts_other_nodes_but_keeps_queues_for_live_reader():
    failed, stopped = node(), node()
    failed.is_alive = True
    failed.shutdown.side_effect = RuntimeError("thread did not exit")
    pubsub = Mock()
    with pytest.raises(ExceptionGroup, match="cleanup failed"):
        module._shutdown_pipeline_nodes(ipc=Mock(), nodes=[failed, stopped], pubsub=pubsub)
    stopped.shutdown.assert_called_once()
    pubsub.close.assert_not_called()


def test_changed_rings_of_the_group_stop_processing():
    pipeline = module.RealtimePipeline.__new__(module.RealtimePipeline)
    pipeline.id, pipeline.started = "pipeline", True
    pipeline.camera_group = SimpleNamespace(id="group", rings_changed=True)
    pipeline.ipc = Mock(pipeline_shutdown_flag=SimpleNamespace(value=False))
    assert not pipeline.alive
    pipeline.ipc.shutdown_pipeline.assert_called_once()
    pipeline.camera_group.rings_changed = False  # the reopened camera's ring came back: the stop and its reason stay
    pipeline.ipc.pipeline_shutdown_flag.value = True
    assert pipeline.failure == module.RINGS_CHANGED_STOP
    assert pipeline.stop_cause == "cameras_changed"


def test_a_running_startup_ends_stopped_not_failed_when_a_camera_change_stops_its_pipeline():
    from freemocap.api import task_interface
    from freemocap.core.pipeline.realtime.startup_status import RealtimeStartupStatus
    from freemocap.core.tasks.background_task_state import BackgroundTaskState
    from freemocap.core.pipeline.posthoc.task_snapshot import TaskRegistry
    pipeline = module.RealtimePipeline.__new__(module.RealtimePipeline)
    pipeline.id, pipeline.started, pipeline.stop_reason = "pipeline", True, None
    pipeline.camera_group = SimpleNamespace(id="group", rings_changed=False)
    pipeline.ipc = Mock(pipeline_shutdown_flag=SimpleNamespace(value=False))
    pipeline.camera_nodes, pipeline.skeleton_inference_node, pipeline.charuco_recorder_node = {}, None, None
    pipeline.aggregation_node = SimpleNamespace(is_alive=True)
    app = SimpleNamespace(startup_status=RealtimeStartupStatus(),
                          inference_service=SimpleNamespace(startup_status=lambda _: None),
                          realtime_pipeline_manager=SimpleNamespace(pipelines={"pipeline": pipeline}),
                          posthoc_pipeline_manager=SimpleNamespace(task_snapshot=TaskRegistry().snapshot),
                          sync_job_manager=SimpleNamespace(task_state=BackgroundTaskState()))
    app.startup_status.begin()
    app.startup_status.pipeline_created("pipeline")
    with patch.object(task_interface.export_jobs, "task_state", BackgroundTaskState()):
        assert task_interface.task_snapshot(app).tasks[0].status == "running", "a live pipeline still waits for its frame"
        assert pipeline.stop_cause is None
        pipeline.camera_group.rings_changed = True  # the person opened or closed a camera
        task = task_interface.task_snapshot(app).tasks[0]
    assert task.status == "cancelled" and task.progress.phase == "cameras_changed"
    assert task.result["status"] == "stopped" and task.result["error"] is None
    assert task.result["message"] == module.RINGS_CHANGED_STOP


def test_a_failure_has_no_stop_cause():
    pipeline = module.RealtimePipeline.__new__(module.RealtimePipeline)
    pipeline.stop_reason = None
    assert pipeline.stop_cause is None


def test_absent_model_files_give_the_ended_pipeline_the_users_text_and_other_failures_keep_the_exit_code():
    """ADR-V7Y4: the realtime error that the UI shows is the user's text only for `ModelFilesAbsentError`."""
    from freemocap.core.tracking.pipeline_runs import MODEL_FILES_ABSENT, ModelFilesAbsentError
    pipeline = module.RealtimePipeline.__new__(module.RealtimePipeline)
    pipeline.id, pipeline.stop_reason, pipeline.camera_nodes, pipeline.charuco_recorder_node = "pipeline", None, {}, None
    pipeline.aggregation_node = SimpleNamespace(worker=SimpleNamespace(name="Aggregator", failure_exitcode=None))
    pipeline.skeleton_inference_node = SimpleNamespace(worker=SimpleNamespace(name="SkeletonInference", failure_exitcode=1))
    for failure, text in ((ModelFilesAbsentError(MODEL_FILES_ABSENT), MODEL_FILES_ABSENT),
                          (RuntimeError("EP did not load"), "SkeletonInference exited with code 1")):
        pipeline.inference_service = SimpleNamespace(startup_failure=lambda pipeline_id, failure=failure: failure)
        assert pipeline.failure == text


@pytest.mark.parametrize("failure,stop_cause", [("RealtimeCameraNode-1625 exited with code 1", None),
                                                (module.RINGS_CHANGED_STOP, "cameras_changed")])
def test_the_error_of_an_ended_pipeline_goes_when_its_camera_group_closes(failure, stop_cause):
    """The state holds the server's current observation: a closed camera group takes its pipeline's error and stop
    cause along."""
    from freemocap.app.freemocap_application import FreemocapApplication
    app = FreemocapApplication.__new__(FreemocapApplication)
    groups = {"group": {"configs": {}}}
    app.camera_group_manager = SimpleNamespace(to_state_dict=lambda: {"camera_groups": dict(groups)})
    app.camera_names = {}
    ended = SimpleNamespace(id="pipeline", camera_group_id="group", camera_ids=["camera"], alive=False,
                            failure=failure, stop_cause=stop_cause)
    app.realtime_pipeline_manager = SimpleNamespace(pipelines={"pipeline": ended})
    app.inference_service = SimpleNamespace(provider_status=lambda: [])
    app.pipeline_holds = lambda cameras=None: ()
    app.quick_checks = SimpleNamespace(snapshot=lambda holds: {})
    app.ep_packs = SimpleNamespace(add_to=lambda snapshot: snapshot)
    app.model_downloads = SimpleNamespace(run=None)
    app.cpu_fallbacks = lambda: []
    entry = app.to_state_dict()["realtime_pipelines"][0]
    assert entry["error"] == failure and entry["stop_cause"] == stop_cause
    groups.clear()  # the person closed all cameras; a later open makes a group with a new id
    entry = app.to_state_dict()["realtime_pipelines"][0]
    assert entry["error"] is None and entry["stop_cause"] is None


def test_a_pipeline_entry_carries_the_eps_of_its_loaded_models():
    """Each EP once, in model order, with skellytracker's label and short name, only from the pipeline's own models; empty until the
    models load. A key that skellytracker does not list keeps the key as its label and short name."""
    import cbor2
    from skellytracker.core.eps import load_catalog
    from freemocap.app.freemocap_application import FreemocapApplication
    from freemocap.core.streaming.message_model import AppStateMessage, PipelineEp, encode_message
    known = load_catalog().keys()[0]
    app = FreemocapApplication.__new__(FreemocapApplication)
    app.camera_group_manager = SimpleNamespace(to_state_dict=lambda: {"camera_groups": {"group": {"configs": {}}}})
    app.camera_names = {}
    pipeline = lambda pipeline_id: SimpleNamespace(id=pipeline_id, camera_group_id="group", camera_ids=["camera"],
                                                   alive=True, failure=None, stop_cause=None)
    app.realtime_pipeline_manager = SimpleNamespace(pipelines={"p1": pipeline("p1"), "p2": pipeline("p2")})
    models = [{"node": "detector", "execution_provider": "unlisted-ep"}, {"node": "pose", "execution_provider": known},
              {"node": "hands", "execution_provider": "unlisted-ep"}, {"node": "replay", "execution_provider": None}]
    app.inference_service = SimpleNamespace(provider_status=lambda: [
        {"pipeline_id": "p1", "mode": "realtime", "requested_provider": "auto", "models": models}])
    app.pipeline_holds = lambda cameras=None: ()
    app.quick_checks = SimpleNamespace(snapshot=lambda holds: {})
    app.ep_packs = SimpleNamespace(add_to=lambda snapshot: snapshot)
    app.model_downloads = SimpleNamespace(run=None)
    app.cpu_fallbacks = lambda: []
    state = app.to_state_dict()
    expected = [{"execution_provider": "unlisted-ep", "label": "unlisted-ep",
                 "short_name": "unlisted-ep"},
                {"execution_provider": known, "label": load_catalog().ep(known)["display_name"],
                 "short_name": load_catalog().ep(known)["short_name"]}]
    assert [entry["execution_providers"] for entry in state["realtime_pipelines"]] == [expected, []]
    snapshot = AppStateMessage.from_state_dict(server_pid=1, state={**state, "certification": None}).state
    assert snapshot.realtime_pipelines[0].execution_providers == tuple(PipelineEp(**row) for row in expected)
    decoded = cbor2.loads(encode_message(AppStateMessage.from_state_dict(server_pid=1, state={**state, "certification": None})))
    assert decoded["state"]["realtime_pipelines"][0]["execution_providers"] == expected


def test_app_state_with_no_pipeline_reports_the_clear_of_the_calibration():
    """The clear belongs to the application, so each app_state carries it also with no pipeline (ADR-3C92)."""
    from freemocap.app.freemocap_application import FreemocapApplication
    from freemocap.core.streaming.message_model import AppStateMessage
    app = FreemocapApplication.__new__(FreemocapApplication)
    app.camera_group_manager = SimpleNamespace(to_state_dict=lambda: {"camera_groups": {}})
    app.realtime_pipeline_manager = SimpleNamespace(pipelines={})
    app.inference_service = SimpleNamespace(provider_status=lambda: [])
    app.pipeline_holds = lambda cameras=None: ()
    app.quick_checks = SimpleNamespace(snapshot=lambda holds: {})
    app.ep_packs = SimpleNamespace(add_to=lambda snapshot: snapshot)
    app.model_downloads = SimpleNamespace(run=None)
    app.cpu_fallbacks = lambda: []
    assert app.to_state_dict()["calibration_cleared"] is False
    app.set_calibration_cleared(True)
    state = app.to_state_dict()
    assert state["calibration_cleared"] is True and state["realtime_pipelines"] == []
    assert AppStateMessage.from_state_dict(server_pid=1, state={**state, "certification": None}).state.calibration_cleared


def test_a_stop_before_the_first_frame_ends_the_startup():
    """The stop of all pipelines does not know the startup; else the UI shows the start animation forever."""
    from freemocap.core.pipeline.realtime.startup_status import RealtimeStartupStatus, realtime_startup_snapshot
    status = RealtimeStartupStatus()
    inference = SimpleNamespace(startup_status=lambda pipeline_id: None)
    pipeline = SimpleNamespace(id="p1", alive=True, stop_cause=None)
    manager = SimpleNamespace(pipelines={"p1": pipeline})
    app = SimpleNamespace(startup_status=status, realtime_pipeline_manager=manager, inference_service=inference)
    status.begin()
    assert realtime_startup_snapshot(app)["status"] == "running"  # no pipeline yet: the start goes on
    status.pipeline_created("p1")
    assert realtime_startup_snapshot(app)["status"] == "running"
    manager.pipelines.clear()
    assert realtime_startup_snapshot(app)["status"] == "stopped"
    [task] = status.tasks_snapshot()[1]
    assert task.status == "cancelled"
    status.begin()
    assert realtime_startup_snapshot(app)["status"] == "running"  # the next start is a new one


def test_app_state_names_each_run_that_uses_the_cpu_because_autos_gpu_ep_did_not_start():
    """Owner, 2026-12-17: the notice comes from the current server state: realtime runs of the shared service and the
    runs of each live posthoc pipeline, by the id of that pipeline; a run that ended is gone."""
    import cbor2
    from freemocap.app.freemocap_application import FreemocapApplication
    from freemocap.core.pipeline.inference_service import InferenceMode
    from freemocap.core.streaming.message_model import AppStateMessage, encode_message

    def service(*clients):
        fake = object.__new__(InferenceService)
        fake._condition, fake._clients = __import__("threading").Condition(), list(clients)
        return fake

    def client(pipeline_id, mode, fallback, closed=False):
        return SimpleNamespace(registration=SimpleNamespace(pipeline_id=pipeline_id, mode=mode), _closed=closed,
                               run_record={"execution": {"cpu_fallback": fallback}})

    gpu = {"execution_provider": "gpu-ep", "label": "GPU EP"}
    app = FreemocapApplication.__new__(FreemocapApplication)
    app.inference_service = service(client("rt1", InferenceMode.REALTIME, gpu), client("rt2", InferenceMode.REALTIME, None),
                                    client("rt3", InferenceMode.REALTIME, gpu, closed=True))
    posthoc = SimpleNamespace(alive=True, inference_services=[service(client("graph", InferenceMode.POSTHOC, gpu))])
    app.posthoc_pipeline_manager = SimpleNamespace(pipelines={"ph1": posthoc, "ph2": SimpleNamespace(alive=False)})
    fallbacks = app.cpu_fallbacks()
    assert [(item.pipeline_id, item.mode, item.label) for item in fallbacks] == [("rt1", "realtime", "GPU EP"),
                                                                              ("ph1", "posthoc", "GPU EP")]
    message = cbor2.loads(encode_message(AppStateMessage.from_state_dict(server_pid=1, state={"cpu_fallbacks": fallbacks})))
    assert message["state"]["cpu_fallbacks"][0] == {"pipeline_id": "rt1", "mode": "realtime", "execution_provider": "gpu-ep",
                                                    "label": "GPU EP"}
