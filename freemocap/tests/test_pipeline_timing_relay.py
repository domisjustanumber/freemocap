"""The pipeline-timing message, its shared reader and the per-connection interests that gate it and frames."""
import asyncio
import multiprocessing
import threading
import time
from queue import Queue
from types import SimpleNamespace
from unittest.mock import MagicMock

import cbor2
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from skellycam.core import capture_timings
from skellycam.core.camera.config.camera_config import CameraConfig
from skellycam.core.camera_group.camera_group_manager import CameraGroupManager
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry

from freemocap.api.websocket import websocket_connect
from freemocap.api.websocket.frame_delivery_timing import CAMERA_TO_PAGE_IN_FLIGHT, CameraToPage
from freemocap.api.websocket.frame_relay import FrameRelay
from freemocap.api.websocket.send_serializer import SendSerializer
from freemocap.api.websocket.websocket_server import WebsocketServer
from freemocap.core.pipeline.posthoc.calibration_pipeline import CalibrationPipeline
from freemocap.core.pipeline.posthoc.mocap_pipeline import MocapPipeline, new_timing_records
from freemocap.core.pipeline.posthoc.task_snapshot import TaskRegistry
from freemocap.core.pipeline.realtime.realtime_pipeline import RealtimePipeline
from freemocap.core.streaming.message_composer import compose_messages
from freemocap.core.streaming.producers.producer_contexts import FrameContext, StreamContext
from freemocap.core.streaming.message_model import (
    MessageEnvelope,
    PipelineTimingStreamMessage,
    encode_message,
)
from freemocap.core.streaming.pipeline_timing_relay import PipelineTimingRelay
from freemocap.core.tasks.background_task_state import BackgroundTaskState
from freemocap.pubsub.pubsub_manager import PubSubTopicManager
from freemocap.pubsub.pubsub_topics import PipelineTimingEvent, PipelineTimingMessage, PipelineTimingTopic
from freemocap.tests.test_websocket_disconnect import ClientLogBuffer


def _event(frame: int, node_kind: str = "camera", **overrides) -> PipelineTimingEvent:
    fields = dict(task_id=f"{node_kind}:{frame}", stage="read", node_kind=node_kind, camera_id="cam0", frame_number=frame,
                  start_time_ns=5_000_000_000 + frame, end_time_ns=5_002_000_000 + frame, duration_ms=2.0)
    return PipelineTimingEvent(**{**fields, **overrides})


@pytest.fixture
def pubsub():
    manager = PubSubTopicManager.create(global_kill_flag=multiprocessing.Value("b", False))
    yield manager
    manager.close()


def _pipeline(pubsub: PubSubTopicManager, pipeline_id: str = "abc123") -> RealtimePipeline:
    """A started pipeline with live-looking nodes over a real pubsub; nothing runs in it."""
    pipeline = RealtimePipeline.__new__(RealtimePipeline)
    pipeline.id = pipeline_id
    pipeline.pubsub = pubsub
    pipeline.started = True
    pipeline.camera_group = SimpleNamespace(error=None, id="group1", rings_changed=False, configs={"cam0": CameraConfig(camera_id="cam0", camera_index=0, framerate=30.0)})
    pipeline.camera_nodes = {"cam0": SimpleNamespace(is_alive=True)}
    pipeline.aggregation_node = SimpleNamespace(is_alive=True)
    pipeline.skeleton_inference_node = None
    pipeline.charuco_recorder_node = None
    pipeline.config = SimpleNamespace(log_pipeline_times=True)
    pipeline._timing_subscription = None
    return pipeline


def _publish(pubsub: PubSubTopicManager, *events: PipelineTimingEvent, dropped: int = 0) -> None:
    pubsub.publish(PipelineTimingTopic, PipelineTimingMessage(
        node_kind="camera", camera_id="cam0", samples={"read": [2.0]}, events=list(events), dropped_timing_events=dropped))
    pubsub.drain()


def _decoded_until(relay: PipelineTimingRelay, pipelines: dict, predicate) -> list[dict]:
    deadline = time.monotonic() + 5
    while time.monotonic() < deadline:
        _, messages = relay.latest(pipelines)
        decoded = [cbor2.loads(message) for message in messages]
        if predicate(decoded):
            return decoded
        time.sleep(0.01)
    pytest.fail("The relay never built the expected timing message")


def test_the_message_is_self_contained_and_round_trips():
    event = _event(7, parent_task_ids=["camera:6"], batch_size=2, camera_id=None)
    message = PipelineTimingStreamMessage(
        envelope=MessageEnvelope(sequence=3), mode="realtime", pipeline_id="abc123", camera_group_id="group1",
        realtime_pipeline_active=True, log_pipeline_times_enabled=True, configured_camera_fps_hz=30.0,
        per_node={"aggregator": {"triangulate": [1.5]}}, per_camera={"cam0": {"read": [2.0, 2.5]}}, events=(event,),
        relay_perf_counter_ns=2**40, dropped_timing_events=4, node_lag={"aggregator": 2},
        incomplete_frames=(8, 9), stale_nodes=("skeleton_inference",))
    decoded = cbor2.loads(encode_message(message))
    assert decoded == {
        "kind": "pipeline_timing", "version": 0, "timestamp": 0.0, "sequence": 3,
        "mode": "realtime", "pipeline_id": "abc123", "camera_group_id": "group1",
        "realtime_pipeline_active": True, "log_pipeline_times_enabled": True, "configured_camera_fps_hz": 30.0,
        "per_node": {"aggregator": {"triangulate": [1.5]}}, "per_camera": {"cam0": {"read": [2.0, 2.5]}},
        # None fields are left out, as in every kind.
        "events": [{"task_id": "camera:7", "parent_task_ids": ["camera:6"], "stage": "read", "node_kind": "camera",
                    "frame_number": 7, "start_time_ns": 5_000_000_007, "end_time_ns": 5_002_000_007,
                    "duration_ms": 2.0, "batch_size": 2}],
        "clock_domain": "perf_counter", "relay_perf_counter_ns": 2**40, "dropped_timing_events": 4,
        "node_lag": {"aggregator": 2}, "incomplete_frames": [8, 9], "stale_nodes": ["skeleton_inference"],
    }


def test_without_interest_nothing_is_subscribed_or_built(pubsub):
    relay, pipeline = PipelineTimingRelay(interval_s=0.0), _pipeline(pubsub)
    assert relay.latest({pipeline.id: pipeline}) == (0, ())
    assert pipeline._timing_subscription is None
    assert len(pubsub.topics[PipelineTimingTopic].subscriptions) == 0


def test_the_store_builds_a_capped_window_with_per_message_counts(pubsub):
    relay, pipeline = PipelineTimingRelay(interval_s=0.0), _pipeline(pubsub)
    pipelines = {pipeline.id: pipeline}
    relay.add_interest(object())
    relay.latest(pipelines)  # the first build subscribes
    _publish(pubsub, *(_event(frame) for frame in range(1, 13)), dropped=3)
    (message,) = _decoded_until(relay, pipelines, lambda decoded: decoded and decoded[0]["events"])
    assert message["sequence"] == relay._build
    assert (message["pipeline_id"], message["camera_group_id"], message["mode"]) == ("abc123", "group1", "realtime")
    assert message["realtime_pipeline_active"] and message["log_pipeline_times_enabled"]
    assert message["configured_camera_fps_hz"] == 30.0 and message["clock_domain"] == "perf_counter"
    # The window keeps the newest frame_window + frame_buffer frames.
    assert [event["frame_number"] for event in message["events"]] == list(range(6, 13))
    assert message["dropped_timing_events"] == 3 and message["per_camera"] == {"cam0": {"read": [2.0]}}
    assert message["node_lag"] == {} and message["incomplete_frames"] == [] and message["stale_nodes"] == []
    # The next build still carries the stored events; the per-message counts are of its own interval.
    later = cbor2.loads(relay.latest(pipelines)[1][0])
    assert later["events"] == message["events"] and later["dropped_timing_events"] == 0 and later["per_camera"] == {}
    assert len(pubsub.topics[PipelineTimingTopic].subscriptions) == 1


def test_the_last_interest_ending_releases_the_subscription_and_a_new_one_resubscribes(pubsub):
    relay, pipeline = PipelineTimingRelay(interval_s=0.0), _pipeline(pubsub)
    pipelines = {pipeline.id: pipeline}
    connection = object()
    relay.add_interest(connection)
    relay.latest(pipelines)
    _publish(pubsub, _event(1))
    _decoded_until(relay, pipelines, lambda decoded: decoded and decoded[0]["events"])
    relay.remove_interest(connection)
    assert pipeline._timing_subscription is None and len(pubsub.topics[PipelineTimingTopic].subscriptions) == 0
    assert relay.latest(pipelines)[1] == ()
    _publish(pubsub, _event(2))  # published while nobody listens: not kept
    reconnected = object()
    relay.add_interest(reconnected)
    relay.latest(pipelines)
    _publish(pubsub, _event(3))
    (message,) = _decoded_until(relay, pipelines, lambda decoded: decoded and decoded[0]["events"])
    assert [event["frame_number"] for event in message["events"]] == [3]


def _camera_summary(group_id: str, camera_id: str, windows: dict) -> tuple[dict, int]:
    """A summary as skellycam's camera process makes it, kept with its receipt time (capture-timings.md 6.1, 6.2)."""
    summary = capture_timings.build_summary(
        source="camera", camera_group_id=group_id, camera_id=camera_id, clock="perf_counter_ns", seq=0,
        window_end_ns=10**12, window_ns=10**9, step_ids=windows, windows=windows)
    return summary, capture_timings.main_clock_ns()


def test_capture_timings_follow_the_interest_and_each_step_that_arrives_goes_to_its_group(pubsub):
    cameras = CameraGroupManager(global_kill_flag=multiprocessing.Value("b", False),
                                 worker_registry=MagicMock(spec=WorkerRegistry))
    statuses = SimpleNamespace(orchestrator=SimpleNamespace(camera_statuses={}), removed_statuses={})
    group1 = SimpleNamespace(id="group1", camera_timings={}, _closing=False, cameras=statuses)
    group2 = SimpleNamespace(id="group2", camera_timings={}, _closing=False, cameras=statuses)
    cameras.camera_groups = {"group1": group1, "group2": group2}
    relay, pipeline = PipelineTimingRelay(interval_s=0.0, camera_group_manager=cameras), _pipeline(pubsub)
    pipelines = {pipeline.id: pipeline}
    first, second = object(), object()
    relay.add_interest(first)
    relay.add_interest(second)
    assert cameras.log_capture_times, "the first interest turns the switch on"
    # No summary yet (a camera in its start-up): an empty set, no error.
    first_message = cbor2.loads(relay.latest(pipelines)[1][0])
    assert first_message["capture_steps"] == {} and first_message["capture_delays"] == {}
    # OpenCV steps on cam0, a Media Foundation step and a step with no sample on cam1, a camera of another group.
    ms = 1_000_000
    opencv = {"opencv_retrieve": (30, [4 * ms] * 30), "jpeg_encode": (30, [ms + ms // 2] * 30),
              "arrival_to_published": (30, [2 * ms] * 30)}
    group1.camera_timings = {"cam0": _camera_summary("group1", "cam0", opencv),
                             "cam1": _camera_summary("group1", "cam1", {"camera_sample_copy": (30, [41_000] * 30),
                                                                        "fsync": (0, [])})}
    group2.camera_timings = {"cam9": _camera_summary("group2", "cam9", opencv)}
    message = cbor2.loads(relay.latest(pipelines)[1][0])
    steps = message["capture_steps"]
    assert {camera: list(entries) for camera, entries in steps.items()} == {
        "cam0": ["opencv_retrieve", "jpeg_encode"], "cam1": ["camera_sample_copy", "fsync"]}
    assert steps["cam0"]["opencv_retrieve"] == {"kind": "work", "cadence": "frame", "where": "camera_loop", "n": 30,
                                                "p50_ms": 4.0, "p95_ms": 4.0, "max_ms": 4.0}
    assert steps["cam1"]["camera_sample_copy"]["p50_ms"] == 0.041 and steps["cam1"]["fsync"]["p50_ms"] is None
    # The delays of a summary are relayed apart from the steps (capture-timings.md 4): a display never adds them.
    assert message["capture_delays"] == {"cam0": {"arrival_to_published": {
        "where": "camera_loop", "n": 30, "p50_ms": 2.0, "p95_ms": 2.0, "max_ms": 2.0}}, "cam1": {}}
    relay.remove_interest(first)
    assert cameras.log_capture_times, "a connection that still wants timing keeps the switch on"
    relay.remove_interest(second)
    assert not cameras.log_capture_times, "the last interest turns the switch off"
    relay.add_interest(object())
    assert cameras.log_capture_times, "a new window (a reconnect) turns it on again"


def _timing_app(pipeline: RealtimePipeline, relay: PipelineTimingRelay):
    app = FastAPI()
    app.state.global_kill_flag = SimpleNamespace(value=False)
    app.state.fatal_error = None
    app.include_router(websocket_connect.websocket_router)
    service = SimpleNamespace(
        to_state_dict=lambda: {}, posthoc_pipeline_manager=SimpleNamespace(task_snapshot=TaskRegistry().snapshot, pipelines={}),
        sync_job_manager=SimpleNamespace(task_state=BackgroundTaskState()),
        realtime_pipeline_manager=SimpleNamespace(pipelines={pipeline.id: pipeline}), pipeline_timing_relay=relay)

    async def idle():
        await asyncio.Event().wait()

    def connection_server(*, websocket, fastapi_app):
        server = WebsocketServer.__new__(WebsocketServer)
        server.websocket = websocket
        server._global_kill_flag = fastapi_app.state.global_kill_flag
        server._websocket_should_continue = True
        server._serializer = SendSerializer(websocket)
        server._display_image_sizes = None
        server.ws_tasks = []
        server._app = service
        server._relay = SimpleNamespace(run=idle)
        server._log_relay = ClientLogBuffer(Queue())
        return server
    return app, connection_server


def _kinds(client, count: int) -> list[str]:
    """The kinds of the next `count` binary messages."""
    kinds = []
    while len(kinds) < count:
        message = client.receive()
        assert message["type"] != "websocket.close"
        if "bytes" in message:
            kinds.append(cbor2.loads(message["bytes"])["kind"])
    return kinds


def _next_timing(client) -> dict:
    for _ in range(50):
        message = client.receive()
        assert message["type"] != "websocket.close"
        if "bytes" in message and (decoded := cbor2.loads(message["bytes"]))["kind"] == "pipeline_timing":
            return decoded
    pytest.fail("No pipeline timing message arrived")


def _next_timing_with_events(client) -> dict:
    for _ in range(40):
        if (message := _next_timing(client))["events"]:
            return message
    pytest.fail("No pipeline timing message with events arrived")


def test_two_windows_see_the_same_events(monkeypatch, pubsub):
    pipeline, relay = _pipeline(pubsub), PipelineTimingRelay()
    app, connection_server = _timing_app(pipeline, relay)
    monkeypatch.setattr(websocket_connect, "WebsocketServer", connection_server)
    with TestClient(app) as client, client.websocket_connect("/websocket/connect") as first, \
            client.websocket_connect("/websocket/connect") as second:
        first.send_json({"pipelineTiming": True})
        second.send_json({"pipelineTiming": True})
        _next_timing(first), _next_timing(second)  # both read through the one subscription now
        _publish(pubsub, *(_event(frame) for frame in range(1, 4)))
        events = [_next_timing_with_events(window)["events"] for window in (first, second)]
        assert events[0] == events[1] and [event["frame_number"] for event in events[0]] == [1, 2, 3]
        assert len(pubsub.topics[PipelineTimingTopic].subscriptions) == 1


def test_only_connections_that_ask_get_timing_and_a_reconnect_asks_again(monkeypatch, pubsub):
    pipeline, relay = _pipeline(pubsub), PipelineTimingRelay()
    app, connection_server = _timing_app(pipeline, relay)
    monkeypatch.setattr(websocket_connect, "WebsocketServer", connection_server)
    with TestClient(app) as client:
        with client.websocket_connect("/websocket/connect") as metrics, \
                client.websocket_connect("/websocket/connect") as viewer:
            metrics.send_json({"pipelineTiming": True})
            assert _next_timing(metrics)["pipeline_id"] == "abc123"
            # The viewer never asked: its progress snapshots keep coming, timing never does.
            assert "pipeline_timing" not in _kinds(viewer, 5)
        deadline = time.monotonic() + 5
        while relay._interested and time.monotonic() < deadline:
            time.sleep(0.01)
        assert not relay._interested and pipeline._timing_subscription is None
        with client.websocket_connect("/websocket/connect") as reconnected:
            # A new connection starts without interest until it declares it again.
            assert "pipeline_timing" not in _kinds(reconnected, 4)
            reconnected.send_json({"pipelineTiming": True})
            _next_timing(reconnected)
            _publish(pubsub, _event(4))
            assert [event["frame_number"] for event in _next_timing_with_events(reconnected)["events"]] == [4]
            reconnected.send_json({"pipelineTiming": False})
            deadline = time.monotonic() + 5
            while relay._interested and time.monotonic() < deadline:
                time.sleep(0.01)
            assert not relay._interested


def test_an_invalid_interest_closes_only_that_connection(monkeypatch, pubsub):
    pipeline, relay = _pipeline(pubsub), PipelineTimingRelay()
    app, connection_server = _timing_app(pipeline, relay)
    monkeypatch.setattr(websocket_connect, "WebsocketServer", connection_server)
    with TestClient(app) as client, client.websocket_connect("/websocket/connect") as invalid:
        invalid.send_json({"pipelineTiming": "yes"})
        for _ in range(20):
            message = invalid.receive()
            if message["type"] == "websocket.close":
                assert message["code"] == 1008
                break
        else:
            pytest.fail("The invalid client was not closed")
    assert not relay._interested and not app.state.global_kill_flag.value


def test_a_connection_that_declines_frames_gets_none_and_costs_no_frame_work(monkeypatch, pubsub):
    pipeline, relay = _pipeline(pubsub), PipelineTimingRelay()
    app, timing_server = _timing_app(pipeline, relay)
    started, produced = threading.Event(), []

    def connection_server(*, websocket, fastapi_app):
        server, index = timing_server(websocket=websocket, fastapi_app=fastapi_app), len(produced)
        produced.append(0)

        async def source():
            # Each call is one frame's work (the real source resizes and encodes every camera's JPEG).
            if not started.is_set():
                await asyncio.sleep(0.01)
                return None
            produced[index] += 1
            await asyncio.sleep(0.02)
            return FrameContext(frame_number=produced[index], timestamp=0.0, image_payload=b"jpeg")
        server._relay = FrameRelay(serializer=server._serializer, source=source, connection_id=str(index),
                                   should_continue=lambda: server.should_continue)
        server._relay.set_composition(compose_messages(StreamContext(skeletons=(), camera_ids=("cam0",))))
        return server
    monkeypatch.setattr(websocket_connect, "WebsocketServer", connection_server)
    with TestClient(app) as client:
        with client.websocket_connect("/websocket/connect") as main,                 client.websocket_connect("/websocket/connect") as metrics:
            metrics.send_json({"frames": False})
            metrics.send_json({"pipelineTiming": True})
            _next_timing(metrics)  # handled after the frames declaration
            started.set()
            assert _kinds(main, 30).count("frame") >= 10, "the main window on the same pipeline keeps every frame"
            assert "frame" not in _kinds(metrics, 3) and produced[1] == 0
        with client.websocket_connect("/websocket/connect") as reconnected:
            # A new connection gets frames until it declines them again.
            assert "frame" in _kinds(reconnected, 30)
            reconnected.send_json({"frames": False})
            deadline = time.monotonic() + 5
            while (before := produced[2]) and time.monotonic() < deadline:
                time.sleep(0.2)
                if produced[2] == before:
                    break
            time.sleep(0.3)
            assert produced[2] == before, "no frame work after declining"
            reconnected.send_json({"frames": True})
            assert "frame" in _kinds(reconnected, 60)
        with client.websocket_connect("/websocket/connect") as invalid:
            invalid.send_json({"frames": "no"})
            for _ in range(200):
                if (message := invalid.receive())["type"] == "websocket.close":
                    assert message["code"] == 1008
                    break
            else:
                pytest.fail("The invalid client was not closed")


def _mocap(pipeline_id: str = "posthoc-run", alive: list[bool] | None = None) -> MocapPipeline:
    """A started posthoc mocap pipeline whose worker reports `alive[0]`; nothing runs in it."""
    alive = alive if alive is not None else [True]
    pipeline = MocapPipeline.__new__(MocapPipeline)
    pipeline.id, pipeline.started, pipeline.timing_records = pipeline_id, True, new_timing_records()
    pipeline.recording_info = SimpleNamespace(recording_name="session_1")
    pipeline.worker = SimpleNamespace(is_alive=lambda: alive[0])
    return pipeline


def _posthoc_frame(pipeline: MocapPipeline, frame: int, *, tracked: bool = True, start_ns: int = 1_000) -> None:
    """What the tracking of one frame appends: its camera wait, then the run's spans of the call."""
    pipeline.timing_records.append(PipelineTimingEvent(
        task_id=f"{pipeline.id}:{frame}:batch:video_read:graph.camera_batch_wait", stage="graph.camera_batch_wait",
        node_kind="video_read", frame_number=frame, start_time_ns=start_ns, end_time_ns=start_ns + 10, duration_ms=0.00001,
        batch_size=3))
    if tracked:
        images = [{"frame_index": frame, "camera_id": camera} for camera in ("cam0", "cam1", "cam2")]
        for node_id, span in (("wholebody", "inference"), ("pipeline", "run")):
            pipeline.timing_records.append({"images": images, "node_id": node_id, "span": span, "batch_size": 3,
                                            "start_ns": start_ns + 20, "end_ns": start_ns + 30})


def _posthoc_messages(relay: PipelineTimingRelay, posthoc: dict) -> list[dict]:
    return [message for message in map(cbor2.loads, relay.latest({}, posthoc)[1]) if message["mode"] == "posthoc"]


def test_a_posthoc_run_is_built_only_with_interest_and_tagged_with_its_pipeline_id():
    relay, pipeline = PipelineTimingRelay(interval_s=0.0), _mocap()
    posthoc = {pipeline.id: pipeline}
    _posthoc_frame(pipeline, 0)
    assert relay.latest({}, posthoc) == (0, ())
    assert len(pipeline.timing_records) == 3, "without interest the buffer is not read"
    relay.add_interest(object())
    (message,) = _posthoc_messages(relay, posthoc)
    assert (message["mode"], message["pipeline_id"], message["recording_name"]) == ("posthoc", "posthoc-run", "session_1")
    assert "camera_group_id" not in message  # None is left out: a posthoc run has no camera group
    assert message["realtime_pipeline_active"] and message["log_pipeline_times_enabled"]
    stages = [(event["stage"], event["node_kind"]) for event in message["events"]]
    assert stages == [("graph.camera_batch_wait", "video_read"), ("wholebody.inference", "skeleton_inference"),
                      ("pipeline.run", "skeleton_inference")]
    assert all(event["task_id"].startswith("posthoc-run:") for event in message["events"])
    assert not pipeline.timing_records


def test_a_posthoc_run_started_with_timing_off_says_so_and_sends_no_events():
    relay, pipeline = PipelineTimingRelay(interval_s=0.0), _mocap()
    pipeline.timing_records = None
    relay.add_interest(object())
    (message,) = _posthoc_messages(relay, {pipeline.id: pipeline})
    assert message["log_pipeline_times_enabled"] is False and message["events"] == []


def test_a_posthoc_run_sends_its_tracked_frames_without_lag_or_stale_filtering():
    relay, pipeline = PipelineTimingRelay(interval_s=0.0), _mocap()
    posthoc = {pipeline.id: pipeline}
    relay.add_interest(object())
    # Events far older than the realtime 0.5 s staleness rule, as from a slow CPU run.
    for frame in range(12):
        _posthoc_frame(pipeline, frame, start_ns=frame)
    _posthoc_frame(pipeline, 12, tracked=False)  # its camera wait is in; its tracker call is not
    (message,) = _posthoc_messages(relay, posthoc)
    assert sorted({event["frame_number"] for event in message["events"]}) == list(range(5, 12))
    assert message["node_lag"] == {} and message["stale_nodes"] == [] and message["incomplete_frames"] == []
    _posthoc_frame(pipeline, 13)
    (later,) = _posthoc_messages(relay, posthoc)
    assert max(event["frame_number"] for event in later["events"]) == 13


def test_no_posthoc_message_after_the_run_ends_and_calibration_gives_none():
    relay, alive = PipelineTimingRelay(interval_s=0.0), [True]
    pipeline = _mocap(alive=alive)
    calibration = CalibrationPipeline.__new__(CalibrationPipeline)
    posthoc = {pipeline.id: pipeline, "calibration-run": calibration}
    relay.add_interest(object())
    _posthoc_frame(pipeline, 0)
    assert [message["pipeline_id"] for message in _posthoc_messages(relay, posthoc)] == ["posthoc-run"]
    alive[0] = False
    _posthoc_frame(pipeline, 1)
    assert _posthoc_messages(relay, posthoc) == []
    assert relay._posthoc == {}
    assert _posthoc_messages(relay, {"calibration-run": calibration}) == []


class _Clock:
    def __init__(self, now: int = 0) -> None:
        self.now = now

    def __call__(self) -> int:
        return self.now


def test_camera_to_page_is_arrival_to_acknowledgment_and_a_skipped_frame_gives_no_sample():
    clock = _Clock(10_000_000_000)
    delay = CameraToPage(clock=clock)
    assert delay.summary() is None
    for number in (1, 2, 3):
        delay.sent(number, float(clock.now - 40_000_000 + number))
    clock.now += 10_000_000
    delay.acknowledged(3)  # the page took only its newest frame: 1 and 2 were skipped
    delay.acknowledged(1)
    delay.acknowledged(2)
    assert delay.summary() == {"n": 1, "p50_ms": 50.0, "p95_ms": 50.0, "max_ms": 50.0}  # 49.999997 ms, rounded as skellycam
    delay.acknowledged(9)  # never sent (another connection's number): no sample
    assert delay.summary()["n"] == 1
    clock.now += 1_100_000_000  # over its one-second window: the window is empty again
    assert delay.summary() is None


def test_camera_to_page_keeps_a_fixed_number_of_frames_in_flight_for_a_page_that_never_answers():
    delay = CameraToPage(clock=_Clock(10**12))
    for number in range(1000):
        delay.sent(number, 1.0)
    assert len(delay._in_flight) == CAMERA_TO_PAGE_IN_FLIGHT
    delay.sent(5000, 0.0)  # a frame with no arrival time is not kept
    assert 5000 not in delay._in_flight


def test_each_frame_connection_measures_its_own_acknowledgments_and_a_reconnect_starts_empty(monkeypatch, pubsub):
    pipeline, relay = _pipeline(pubsub), PipelineTimingRelay(interval_s=0.0)
    app, timing_server = _timing_app(pipeline, relay)

    def connection_server(*, websocket, fastapi_app):
        server = timing_server(websocket=websocket, fastapi_app=fastapi_app)
        numbers = iter(range(1, 10**6))

        async def source():
            await asyncio.sleep(0.02)
            # SkellyCam's arrival time, on perf_counter_ns of this machine: 30 ms before the frame leaves the server.
            return FrameContext(frame_number=next(numbers), timestamp=float(time.perf_counter_ns() - 30_000_000),
                                image_payload=b"jpeg")
        server._relay = FrameRelay(serializer=server._serializer, source=source, should_continue=lambda: server.should_continue,
                                   connection_id=websocket.query_params.get("connection_id", "unidentified"),
                                   camera_to_page=relay.camera_to_page)
        server._relay.set_composition(compose_messages(StreamContext(skeletons=(), camera_ids=("cam0",))))
        return server
    monkeypatch.setattr(websocket_connect, "WebsocketServer", connection_server)

    def acknowledge(page, count: int) -> None:
        acknowledged = 0
        while acknowledged < count:
            message = page.receive()
            if "bytes" in message and (decoded := cbor2.loads(message["bytes"]))["kind"] == "frame":
                page.send_json({"frameNumber": decoded["frame_number"]})
                acknowledged += 1

    def camera_to_page(metrics, predicate) -> dict:
        for _ in range(200):
            if predicate(found := _next_timing(metrics).get("camera_to_page", {})):
                return found
        pytest.fail("No camera-to-page summary as expected")

    with TestClient(app) as client:
        with client.websocket_connect("/websocket/connect?connection_id=metrics") as metrics:
            metrics.send_json({"frames": False})
            metrics.send_json({"pipelineTiming": True})
            with client.websocket_connect("/websocket/connect?connection_id=answers") as answers, \
                    client.websocket_connect("/websocket/connect?connection_id=silent") as silent:
                acknowledge(answers, 5)
                found = camera_to_page(metrics, lambda found: "answers" in found)
                # The silent page gets frames too, but it answers none: no sample, and its frames in flight stay bounded.
                assert set(found) == {"answers"} and found["answers"]["n"] >= 1 and found["answers"]["p50_ms"] >= 30
                assert silent.receive()["type"] != "websocket.close"
            camera_to_page(metrics, lambda found: found == {})  # the page closed: its row goes
            with client.websocket_connect("/websocket/connect?connection_id=again") as again:
                acknowledge(again, 3)
                assert set(camera_to_page(metrics, lambda found: "again" in found)) == {"again"}
