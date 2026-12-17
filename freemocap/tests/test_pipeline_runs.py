"""The detector choice selects a skellytracker 2.0 built-in pipeline and its EP; the pipeline file sets each model.

The RTMPose pipeline choice (ADR-77EQ):

- `RTMPOSE_PIPELINE_KEYS`, next to `PIPELINE_KEYS`, is the one map from the option to a built-in pipeline of
  skellytracker: `default` to `yolox-rtmw-wholebody@skellytracker` (RTMW size `l-256`) and `high_res` to
  `yolox-rtmw-wholebody-high-res@skellytracker` (RTMW size `l-384`).
- freemocap passes the key and no model and no size. `load_detector_pipeline` returns the config of `load_pipeline`
  of the key with no change. Other detectors ignore the choice.
- The wire value and the saved value is the option name: `rtmpose_pipeline` in `CameraNodeConfig` and
  `rtmPosePipeline` in `PosthocMocapPipelineConfig`, of the type `Literal["default", "high_res"]`. pydantic refuses
  each other value (HTTP 422). A setting or a request without the field gets `default`. A realtime change of the
  choice changes `skeleton_settings`, so the inference starts again.
- freemocap accepts and ignores an old model name (`rtmw-x-l_256x192`, `rtmw-x-l_384x288`, `rtmw-l-m_256x192`) in a
  saved setting, a saved recording configuration and an API request. An old name never selects a pipeline: also the
  old High Res name gives Default. No migration changes a file of a user. `rtmpose_model_name` is in
  `RETIRED_REALTIME_FIELDS` of `CameraNodeConfig`; `PosthocMocapPipelineConfig` and `QuickCheckRequest` drop it with
  the pydantic default `extra="ignore"`.

Absent model files at a start (ADR-V7Y4): `start_detector_run` catches `MissingDependencyError` of
`skellytracker.core.errors` from `start_pipeline`. When its `extra` is None (absent files), it raises
`ModelFilesAbsentError` with the text `MODEL_FILES_ABSENT`: "Model files not on this system. Download them in the
Skeleton detection pipeline row of the settings." The row name is from ADR-KFW1. This applies to realtime
and posthoc and to each pipeline choice. The skellytracker error is its `__cause__`, and the server log keeps the file
names. A missing extra stays the skellytracker error. The error type selects the text: no code reads the text of a
skellytracker error.

Start failure of Auto (owner, 2026-12-17): when the GPU EP that Auto chose raises `EpUnavailableError`,
`SessionCreationError` or `VRAMExhaustionError` at the start, the run starts on `cpu`, and `execution.cpu_fallback` of
the record names that EP (key and label). An EP chosen by name, a CPU failure and each other error stop the run with
their error. When the CPU's fp32 files are absent, `ModelFilesAbsentError` says so with the EP's label.
"""
from types import SimpleNamespace

import numpy as np
import pytest

pytest.importorskip("skellytracker.core.pipelines")

from freemocap.core.tracking import pipeline_runs


def test_the_pipeline_is_skellytrackers_built_in_and_the_recorded_model_names_come_from_it():
    from skellytracker.core.pipelines import load_pipeline
    built_in = load_pipeline(pipeline_runs.PIPELINE_KEYS["rtmpose"])
    assert pipeline_runs.load_detector_pipeline("rtmpose") == built_in  # freemocap sets no model and no size
    params = {node.id: node.params for node in built_in.nodes if node.type == "onnx_model"}
    for node in (pipeline_runs.RTMW_NODE, pipeline_runs.PERSON_NODE):
        assert pipeline_runs.detector_model_name("rtmpose", node) == f"{params[node].key.split('@')[0]}-{params[node].size}"


@pytest.mark.parametrize("choice, size", [("default", "l-256"), ("high_res", "l-384")])
def test_each_pipeline_choice_loads_one_skellytracker_pipeline_and_names_its_rtmw_size(monkeypatch, choice, size):
    """Core passes the key: the pipeline file of skellytracker sets the size, which the recorded name gives."""
    import skellytracker.core.pipelines as pipelines
    config = pipeline_runs.load_detector_pipeline("rtmpose", choice)
    assert config == pipelines.load_pipeline(pipeline_runs.RTMPOSE_PIPELINE_KEYS[choice])
    assert pipeline_runs.detector_model_name("rtmpose", pipeline_runs.RTMW_NODE, choice) == f"rtmw-wholebody133-{size}"
    assert pipeline_runs.detector_model_name("rtmpose", pipeline_runs.PERSON_NODE, choice) == "yolox-person-m"
    assert pipeline_runs.load_detector_pipeline("mediapipe", choice) == pipelines.load_pipeline(pipeline_runs.PIPELINE_KEYS["mediapipe"])
    started = {}
    monkeypatch.setattr(pipelines, "start_pipeline", lambda config, **kwargs: started.update(config=config) or "run")
    pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="video",
                                     execution_provider="cpu", rtmpose_pipeline=choice)
    assert started["config"] == config


def raising(error):
    def start_pipeline(config, **kwargs):
        raise error
    return start_pipeline


def absent_files_error():
    from skellytracker.core.errors import MissingDependencyError
    return MissingDependencyError(None, ("person", "wholebody"), files=("yolox-person-m_b3_fp16.onnx",),
                                  reason="the ONNX file yolox-person-m_b3_fp16.onnx is not on this system")


@pytest.mark.parametrize("choice", ["default", "high_res"])
def test_absent_model_files_give_the_users_text_and_keep_skellytrackers_error_as_the_cause(monkeypatch, choice):
    """ADR-V7Y4: the error type, not its text, selects the user's text."""
    import skellytracker.core.pipelines as pipelines
    original = absent_files_error()
    monkeypatch.setattr(pipelines, "start_pipeline", raising(original))
    with pytest.raises(pipeline_runs.ModelFilesAbsentError) as raised:
        pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="video",
                                         execution_provider="cpu", rtmpose_pipeline=choice)
    assert str(raised.value) == "Model files not on this system. Download them in the Skeleton detection pipeline row of the settings."
    assert raised.value.__cause__ is original


def test_a_missing_extra_is_not_a_model_file_and_stays_skellytrackers_error(monkeypatch):
    import skellytracker.core.pipelines as pipelines
    from skellytracker.core.errors import MissingDependencyError
    original = MissingDependencyError("mediapipe", ("holistic",))
    monkeypatch.setattr(pipelines, "start_pipeline", raising(original))
    with pytest.raises(MissingDependencyError) as raised:
        pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="video", execution_provider="cpu")
    assert raised.value is original


def test_the_pipeline_choice_defaults_to_default_and_refuses_an_unknown_value():
    from pydantic import ValidationError
    from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
    from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
    assert CameraNodeConfig().rtmpose_pipeline == PosthocMocapPipelineConfig().rtmpose_pipeline == "default"
    assert PosthocMocapPipelineConfig.model_validate({"rtmPosePipeline": "high_res"}).rtmpose_pipeline == "high_res"
    assert CameraNodeConfig(rtmpose_pipeline="high_res").skeleton_settings != CameraNodeConfig().skeleton_settings
    for model, field in ((CameraNodeConfig, "rtmpose_pipeline"), (PosthocMocapPipelineConfig, "rtmPosePipeline")):
        with pytest.raises(ValidationError):
            model.model_validate({field: "yolox-rtmw-wholebody-high-res@skellytracker"})


@pytest.mark.parametrize("old_name", ["rtmw-x-l_256x192", "rtmw-x-l_384x288", "rtmw-l-m_256x192"])
def test_a_saved_old_model_name_loads_and_the_run_starts_the_built_in_pipeline(monkeypatch, old_name):
    """A saved setting, recording or request that names an old model still loads; the name has no effect."""
    import skellytracker.core.pipelines as pipelines
    from freemocap.core.pipeline.realtime.camera_node_config import CameraNodeConfig
    from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
    configs = (PosthocMocapPipelineConfig.model_validate({"rtmPoseModelName": old_name}),
               PosthocMocapPipelineConfig.model_validate({"rtmpose_model_name": old_name}),
               CameraNodeConfig.model_validate({"rtmpose_model_name": old_name}))
    for config in configs:
        assert config.detector_type == "rtmpose" and "rtmpose_model_name" not in config.model_dump()
        assert config.rtmpose_pipeline == "default"  # also the old High Res name selects no pipeline
    started = {}
    monkeypatch.setattr(pipelines, "start_pipeline", lambda config, **kwargs: started.update(config=config) or "run")
    pipeline_runs.start_detector_run(detector_type=configs[0].detector_type, camera_ids=["0"], running_mode="video",
                                     execution_provider="cpu")
    assert started["config"] == pipelines.load_pipeline(pipeline_runs.PIPELINE_KEYS["rtmpose"])


def test_a_key_passes_unchanged_and_auto_takes_the_recommendation(monkeypatch):
    from skellytracker.core import eps
    monkeypatch.setattr(eps, "recommend", lambda form: SimpleNamespace(chosen=SimpleNamespace(ep_key="cpu", device_key=None), options=()))
    assert pipeline_runs.run_ep_choice("any-ep-key") == ("any-ep-key", None, None)
    for auto in (None, "auto"):
        assert pipeline_runs.run_ep_choice(auto)[0] == "cpu"


@pytest.mark.parametrize(("detector_type", "needs_ep", "expected"), [("rtmpose", True, "cpu"), ("mediapipe", False, None)])
def test_an_ep_is_given_only_when_the_pipeline_needs_one(monkeypatch, detector_type, needs_ep, expected):
    import skellytracker.core.pipelines as pipelines
    started = {}
    monkeypatch.setattr(pipeline_runs, "load_detector_pipeline", lambda *args: "config")
    monkeypatch.setattr(pipelines, "check_pipeline", lambda config: SimpleNamespace(needs_execution_provider=needs_ep))
    monkeypatch.setattr(pipelines, "export_pipeline", lambda config, resolved: {})
    monkeypatch.setattr(pipelines, "start_pipeline", lambda config, **kwargs: started.update(kwargs) or "run")
    monkeypatch.setattr(pipeline_runs, "run_ep_choice", lambda requested, device=None: ("cpu", None, None))
    run, record = pipeline_runs.start_detector_run(detector_type=detector_type, camera_ids=["0", "1"], running_mode="live")
    assert run == "run" and record["execution"]["requested"] == expected
    assert started["execution_provider"] == expected and started["ep_options"] is None and started["device"] is None
    assert started["camera_ids"] == ["0", "1"] and started["running_mode"] == "live"


def test_auto_passes_the_options_and_device_of_the_recommendation_to_the_run(monkeypatch):
    import skellytracker.core.pipelines as pipelines
    from skellytracker.core import eps
    recommendation = SimpleNamespace(chosen=SimpleNamespace(ep_key="gpu-ep", device_key="gpu:0"), options=(("prefer_nhwc", "1"),))
    monkeypatch.setattr(eps, "recommend", lambda form: recommendation if form == "performance" else None)
    started = {}
    monkeypatch.setattr(pipeline_runs, "load_detector_pipeline", lambda *args: "config")
    monkeypatch.setattr(pipelines, "check_pipeline", lambda config: SimpleNamespace(needs_execution_provider=True))
    monkeypatch.setattr(pipelines, "start_pipeline", lambda config, **kwargs: started.update(kwargs) or "run")
    monkeypatch.setattr(pipelines, "export_pipeline", lambda config, resolved: {"exported": config, "resolved": resolved})
    run, record = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live")
    assert run == "run" and record["execution"] == {"selected": None, "selected_device": None, "requested": "gpu-ep",
                                                    "options": {"prefer_nhwc": "1"}, "device": "gpu:0", "preprocess": "auto",
                                                    "cpu_fallback": None}
    assert (started["execution_provider"], started["ep_options"], started["device"]) == ("gpu-ep", {"prefer_nhwc": "1"}, "gpu:0")


def test_the_preprocess_choice_reaches_the_run_and_the_record(monkeypatch):
    import skellytracker.core.pipelines as pipelines
    started = {}
    monkeypatch.setattr(pipelines, "start_pipeline", lambda config, **kwargs: started.update(kwargs) or "run")
    monkeypatch.setattr(pipeline_runs, "run_ep_choice", lambda requested, device=None: ("cpu", None, None))
    _, record = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live")
    assert started["preprocess"] == record["execution"]["preprocess"] == "auto"
    _, record = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live", preprocess="gpu")
    assert started["preprocess"] == record["execution"]["preprocess"] == "gpu"


@pytest.fixture(scope="module")
def rtmw_schema():
    run, _ = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live", execution_provider="cpu")
    with run:
        return run.output_schema


def _rtmw_result(schema, *, score, box, present=True, detector_ran=True):
    """A camera result as the run delivers it: the canonical `wholebody` value and the upright `boxes` value (x1, y1, x2, y2)."""
    from skellytracker.core.pipelines import CanonicalKeypoints, OutputBoxes
    names = tuple(schema[pipeline_runs.RTMW_NODE]["point_names"])
    xy = np.stack([np.arange(len(names), dtype=float), np.arange(len(names), dtype=float) + 0.5], axis=-1)
    keypoints = CanonicalKeypoints(names, xy[None], np.asarray(score, float)[None], (), np.array([present]), np.ones(1))
    boxes = OutputBoxes(np.asarray([box], float), np.array([0.8]), np.array([-1]), np.array([present]), np.array([detector_ran]))
    return {"0": {pipeline_runs.RTMW_NODE: keypoints, pipeline_runs.BOXES_OUTPUT: boxes, "frame_index": 12,
                  "image_width": 640, "image_height": 480, "timestamp_ms": 5.0, "node_ran": {}}}


def test_rtmw_points_are_taken_by_name_and_gated_at_0_5(rtmw_schema):
    names = tuple(rtmw_schema[pipeline_runs.RTMW_NODE]["point_names"])
    score = np.full(len(names), 0.9)
    score[names.index("body/left_shoulder")] = 0.49
    score[names.index("body/right_shoulder")] = 0.5
    observation = pipeline_runs.observations_from_results(
        _rtmw_result(rtmw_schema, score=score, box=(80.0, 40.0, 120.0, 60.0)), rtmw_schema, "rtmpose")["0"]
    assert observation.frame_number == 12 and observation.image_size == (480, 640)
    stage = observation.stages[pipeline_runs.STAGE]
    keypoints = stage.keypoints
    assert keypoints.names == names
    column = names.index("left_hand/wrist")
    np.testing.assert_array_equal(keypoints.xyz_by_name("left_hand/wrist"), [column, column + 0.5, 0.0])
    assert np.isnan(keypoints.xyz_by_name("body/left_shoulder")).all()
    assert keypoints.visibility[keypoints.index_of("body/left_shoulder")] == 0.0
    assert keypoints.visibility[keypoints.index_of("body/right_shoulder")] == 0.5
    box = stage.bounding_boxes[0]
    assert (box.x1, box.y1, box.x2, box.y2, box.confidence) == (80.0, 40.0, 120.0, 60.0, 0.8)
    assert stage.detector_ran


def test_the_user_confidence_threshold_sets_the_rtmw_gate(rtmw_schema):
    names = tuple(rtmw_schema[pipeline_runs.RTMW_NODE]["point_names"])
    result = _rtmw_result(rtmw_schema, score=np.full(len(names), 0.5), box=(80.0, 40.0, 120.0, 60.0))
    kept = pipeline_runs.observations_from_results(result, rtmw_schema, "rtmpose")["0"].stages[pipeline_runs.STAGE]
    gated = pipeline_runs.observations_from_results(result, rtmw_schema, "rtmpose", rtmw_min_score=0.6)["0"].stages[pipeline_runs.STAGE]
    assert np.isfinite(kept.keypoints.xyz_by_name("body/nose")).all()
    assert np.isnan(gated.keypoints.xyz_by_name("body/nose")).all() and gated.keypoints.n_valid == 0


def test_the_rtmw_box_is_clipped_to_whole_pixels_and_an_absent_person_has_no_box(rtmw_schema):
    count = len(rtmw_schema[pipeline_runs.RTMW_NODE]["point_names"])
    clipped = pipeline_runs.observations_from_results(
        _rtmw_result(rtmw_schema, score=np.ones(count), box=(610.2, -5.45, 651.2, 25.85), detector_ran=False), rtmw_schema, "rtmpose")
    box = clipped["0"].stages[pipeline_runs.STAGE].bounding_boxes[0]
    assert (box.x1, box.y1, box.x2, box.y2) == (610.0, 0.0, 640.0, 25.0)
    assert not clipped["0"].stages[pipeline_runs.STAGE].detector_ran
    absent = pipeline_runs.observations_from_results(
        _rtmw_result(rtmw_schema, score=np.zeros(count), box=(np.nan,) * 4, present=False), rtmw_schema, "rtmpose")
    stage = absent["0"].stages[pipeline_runs.STAGE]
    assert stage.bounding_boxes == [] and stage.keypoints.n_valid == 0


def test_an_absent_rtmw_row_is_all_missing_whatever_its_values():
    names, xyz, score = pipeline_runs._person(("a", "b"), np.ones((1, 2, 2)), None, np.ones((1, 2)), np.array([False]))
    assert names == ("a", "b") and np.isnan(xyz).all() and not score.any()


def test_a_3d_holistic_value_keeps_its_z_and_a_2d_value_gets_z_0():
    xy, z, score = np.ones((1, 2, 2)), np.array([[0.25, np.nan]]), np.full((1, 2), 0.7)
    _, holistic, _ = pipeline_runs._person(("a", "b"), xy, z, score, np.array([True]))
    np.testing.assert_array_equal(holistic, [[1.0, 1.0, 0.25], [1.0, 1.0, np.nan]])
    _, flat, kept = pipeline_runs._person(("a", "b"), xy, None, score, np.array([True]))
    np.testing.assert_array_equal(flat, [[1.0, 1.0, 0.0], [1.0, 1.0, 0.0]])
    np.testing.assert_array_equal(kept, [0.7, 0.7])


@pytest.mark.parametrize("detector_type", ["rtmpose", "mediapipe"])
def test_point_names_and_connections_use_the_names_of_the_observations(detector_type):
    names = pipeline_runs.detector_point_names(detector_type)
    edges = pipeline_runs.detector_connections(detector_type)
    node = pipeline_runs.RTMW_NODE if detector_type == "rtmpose" else pipeline_runs.HOLISTIC_NODE
    assert 0 < len(edges) == len(pipeline_runs._output_schema(detector_type)[node]["edges"])
    assert all(a in names and b in names for a, b in edges)
    assert {"body/nose", "left_hand/wrist", "left_hand/thumb_cmc"} <= set(names)
    if detector_type == "rtmpose":
        # a raw RTMW hand or foot name is not a canonical name
        assert ("body/left_ankle", "body/left_big_toe") in edges or ("body/left_big_toe", "body/left_ankle") in edges
        assert not any(name.startswith("feet/") or name.endswith("_thumb1") for edge in edges for name in edge)


def test_a_real_holistic_run_gives_one_body_stage_with_its_point_names():
    run, record = pipeline_runs.start_detector_run(detector_type="mediapipe", camera_ids=["0", "1"], running_mode="live")
    from skellytracker.core.pipelines import Frame
    with run:
        results = run.process_batch({"1": Frame(np.zeros((48, 64, 3), np.uint8), frame_index=3, timestamp_ms=10.0)})
        observations = pipeline_runs.observations_from_results(results, run.output_schema, "mediapipe")
    assert record["execution"]["requested"] is None and set(observations) == {"1"}
    stage = observations["1"].stages[pipeline_runs.STAGE]
    assert stage.keypoints.names[:2] == ("body/nose", "body/left_eye_inner") and len(stage.keypoints.names) == 553
    assert stage.bounding_boxes == [] and stage.detector_ran
    assert observations["1"].image_size == (48, 64) and observations["1"].frame_number == 3


def test_skellytracker_says_which_detector_takes_an_ep():
    assert pipeline_runs.detector_takes_execution_provider("rtmpose")
    assert not pipeline_runs.detector_takes_execution_provider("mediapipe")


def test_the_users_device_of_an_explicit_ep_reaches_the_run_and_auto_ignores_it(monkeypatch):
    import skellytracker.core.pipelines as pipelines
    from skellytracker.core import eps
    recommendation = SimpleNamespace(chosen=SimpleNamespace(ep_key="gpu-ep", device_key="gpu:0"), options=())
    monkeypatch.setattr(eps, "recommend", lambda form: recommendation)
    monkeypatch.setattr(pipeline_runs, "load_detector_pipeline", lambda *args: "config")
    monkeypatch.setattr(pipelines, "check_pipeline", lambda config: SimpleNamespace(needs_execution_provider=True))
    monkeypatch.setattr(pipelines, "export_pipeline", lambda config, resolved: {})
    started = {}
    monkeypatch.setattr(pipelines, "start_pipeline", lambda config, **kwargs: started.update(kwargs) or "run")
    pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live",
                                     execution_provider="gpu-ep", execution_device="gpu:1")
    assert (started["execution_provider"], started["device"]) == ("gpu-ep", "gpu:1")
    pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live", execution_device="gpu:1")
    assert (started["execution_provider"], started["device"]) == ("gpu-ep", "gpu:0")


def test_the_record_of_a_real_run_is_the_exported_pipeline_and_the_ep_choice_as_data():
    import json
    run, record = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="video",
                                                   execution_provider="cpu")
    with run:
        models = run.models
    assert json.loads(json.dumps(record)) == record  # JSON types only, as a recording keeps it
    assert record["pipeline"]["pipeline_id"] and record["running_mode"] == "video"
    nodes = {node["id"]: node for node in record["pipeline"]["nodes"]}
    assert all(nodes[node]["params"]["sidecar_sha256"] == model["sidecar_sha256"] for node, model in models.items())
    assert {node: model["size"] for node, model in models.items()} == {
        node: nodes[node]["params"]["size"] for node in (pipeline_runs.RTMW_NODE, pipeline_runs.PERSON_NODE)}
    assert record["execution"] == {"selected": "cpu", "selected_device": None, "requested": "cpu", "options": None, "device": None,
                                   "preprocess": "auto", "cpu_fallback": None}


def test_the_stored_confidence_is_the_score_after_the_gate_and_raw_score_is_not_stored(rtmw_schema):
    """skellytracker's score is in [0, 1] (RTMW calibrated, Holistic visibility); freemocap stores it as given."""
    names = tuple(rtmw_schema[pipeline_runs.RTMW_NODE]["point_names"])
    score = np.full(len(names), 0.9)
    score[names.index("body/left_shoulder")] = 0.97
    score[names.index("body/right_shoulder")] = 0.3
    keypoints = pipeline_runs.observations_from_results(
        _rtmw_result(rtmw_schema, score=score, box=(80.0, 40.0, 120.0, 60.0)), rtmw_schema, "rtmpose")["0"].stages[pipeline_runs.STAGE].keypoints
    assert keypoints.visibility[keypoints.index_of("body/left_shoulder")] == 0.97
    assert np.isfinite(keypoints.xyz_by_name("body/left_shoulder")).all()
    assert keypoints.visibility[keypoints.index_of("body/right_shoulder")] == 0.0  # below the gate: missing
    assert np.isnan(keypoints.xyz_by_name("body/right_shoulder")).all()

    from skellytracker.core.pipelines import CanonicalKeypoints
    holistic_names = ("body/nose", "body/left_eye", "body/right_eye")
    visibility = np.array([[0.8, 0.1, np.nan]])
    value = CanonicalKeypoints(holistic_names, np.ones((1, 3, 2)), visibility, (), np.array([True]), np.ones(1), z=np.zeros((1, 3)))
    result = {"0": {pipeline_runs.HOLISTIC_NODE: value, "frame_index": 0, "image_width": 64, "image_height": 48}}
    stored = pipeline_runs.observations_from_results(result, {}, "mediapipe")["0"].stages[pipeline_runs.STAGE].keypoints.visibility
    assert stored[0] == 0.8 and stored[1] == 0.1 and np.isnan(stored[2])


def test_a_timing_sink_turns_every_span_on_and_the_record_keeps_the_config_without_them(monkeypatch):
    import skellytracker.core.pipelines as pipelines
    started = []
    monkeypatch.setattr(pipelines, "start_pipeline", lambda config, **kwargs: started.append((config, kwargs)) or "run")
    monkeypatch.setattr(pipeline_runs, "run_ep_choice", lambda requested, device=None: ("cpu", None, None))
    sink = [].append
    _, plain = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live")
    _, timed = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live", timing_sink=sink)
    (plain_config, plain_kwargs), (timed_config, timed_kwargs) = started
    assert plain_kwargs["timing_sink"] is None and plain_config.instrumentation.timing_spans == []
    assert timed_kwargs["timing_sink"] is sink
    spans = {info.type: info.timing_spans for info in pipelines.list_node_types()}
    assert timed_config.instrumentation.timing_spans == [
        f"{node.id}.{span}" for node in timed_config.nodes for span in spans[node.type]] + [
            "pipeline.run", "frame.decode", "frame.upload"]
    assert "wholebody.inference" in timed_config.instrumentation.timing_spans
    config = pipeline_runs.load_detector_pipeline("rtmpose")
    assert timed["pipeline"] == plain["pipeline"] == pipelines.export_pipeline(config, resolved=True)


def test_a_real_timed_run_sends_its_header_and_span_events_to_the_sink():
    from skellytracker.core.pipelines import Frame
    from freemocap.core.pipeline.pipeline_timing_events import SkellytrackerTimingEvents
    records: list[dict] = []
    run, record = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0", "1"], running_mode="live",
                                                   execution_provider="cpu", timing_sink=records.append)
    with run:
        _, plain = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0", "1"], running_mode="live",
                                                    execution_provider="cpu")
        assert record == plain
        assert [item for item in records if "schema" in item] == records  # the header comes when the run starts
        run.process_batch({camera: Frame(np.zeros((48, 64, 3), np.uint8), frame_index=5, timestamp_ms=1.0) for camera in ("0", "1")})
    converter = SkellytrackerTimingEvents(pipeline_id="live")
    events = {event.stage: event for event in converter.convert(records)}
    assert converter.header is not None and converter.header["spans_on"][-3:] == ["pipeline.run", "frame.decode", "frame.upload"]
    assert {"pipeline.run", "person.preprocess", "person.inference", "person.postprocess"} <= set(events)
    run_event = events["pipeline.run"]
    assert (run_event.frame_number, run_event.batch_size) == (5, 2)
    assert all(event.parent_task_ids == [run_event.task_id] for stage, event in events.items() if stage != "pipeline.run")
    assert all(run_event.start_time_ns <= event.start_time_ns <= event.end_time_ns <= run_event.end_time_ns
               for event in events.values())


def _auto_on_gpu(monkeypatch, start):
    """Auto recommends `gpu-ep`; `start(provider)` stands in for skellytracker's start of the run."""
    import skellytracker.core.pipelines as pipelines
    from skellytracker.core import eps
    started = []
    monkeypatch.setattr(eps, "recommend", lambda form: SimpleNamespace(
        chosen=SimpleNamespace(ep_key="gpu-ep", device_key="gpu:0"), options=()))
    monkeypatch.setattr(eps, "status", lambda: SimpleNamespace(eps=(SimpleNamespace(key="gpu-ep", label="GPU EP"),)))
    monkeypatch.setattr(pipeline_runs, "load_detector_pipeline", lambda *args: "config")
    monkeypatch.setattr(pipelines, "check_pipeline", lambda config: SimpleNamespace(needs_execution_provider=True))
    monkeypatch.setattr(pipelines, "export_pipeline", lambda config, resolved: {})
    monkeypatch.setattr(pipelines, "start_pipeline",
                        lambda config, **kwargs: started.append(kwargs["execution_provider"]) or start(kwargs["execution_provider"]))
    return started


def _fails_on(provider, error):
    def start(given):
        if given == provider:
            raise error
        return "run"
    return start


@pytest.mark.parametrize("error", ["unavailable", "session", "vram"])
def test_auto_whose_gpu_ep_does_not_start_runs_on_the_cpu_and_the_record_names_the_ep(monkeypatch, error):
    from skellytracker.core.errors import EpUnavailableError, SessionCreationError, VRAMExhaustionError
    raised = {"unavailable": EpUnavailableError("no device"), "session": SessionCreationError("no session"),
              "vram": VRAMExhaustionError("no memory")}[error]
    started = _auto_on_gpu(monkeypatch, _fails_on("gpu-ep", raised))
    run, record = pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live")
    assert run == "run" and started == ["gpu-ep", "cpu"]
    assert record["execution"]["requested"] == "cpu" and record["execution"]["device"] is None
    assert record["execution"]["cpu_fallback"] == {"execution_provider": "gpu-ep", "label": "GPU EP"}


def test_an_ep_chosen_by_name_a_cpu_failure_and_other_errors_are_not_retried(monkeypatch):
    from skellytracker.core.errors import EpUnavailableError, SessionCreationError
    started = _auto_on_gpu(monkeypatch, _fails_on("gpu-ep", EpUnavailableError("no device")))
    with pytest.raises(EpUnavailableError):
        pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live",
                                         execution_provider="gpu-ep")
    assert started == ["gpu-ep"]
    started = _auto_on_gpu(monkeypatch, _fails_on("cpu", SessionCreationError("no session")))
    with pytest.raises(SessionCreationError):
        pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live",
                                         execution_provider="cpu")
    started = _auto_on_gpu(monkeypatch, _fails_on("gpu-ep", ValueError("a bug")))
    with pytest.raises(ValueError):
        pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live")
    assert started == ["gpu-ep"]
    started = _auto_on_gpu(monkeypatch, _fails_on("gpu-ep", absent_files_error()))
    with pytest.raises(pipeline_runs.ModelFilesAbsentError):
        pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live")
    assert started == ["gpu-ep"]


def test_auto_falls_back_but_absent_cpu_model_files_say_so_plainly(monkeypatch):
    from skellytracker.core.errors import SessionCreationError

    def start(given):
        if given == "gpu-ep":
            raise SessionCreationError("no session")
        raise absent_files_error()

    _auto_on_gpu(monkeypatch, start)
    with pytest.raises(pipeline_runs.ModelFilesAbsentError) as raised:
        pipeline_runs.start_detector_run(detector_type="rtmpose", camera_ids=["0"], running_mode="live")
    assert str(raised.value).startswith("Auto chose GPU EP, which could not start on this system. The CPU provider can "
                                        "run instead, but its model files are not on this system.")
