"""The pop-up of an unchecked camera model, the server side (ADR-E9BT): the unchecked models in the state, "Check now" (a
start check of the camera part only, which writes no start check record), the wedged cameras that a run gives back,
the order of the reap of an ended run (the hold is in place before `run` clears), freemocap's hold of the wedged
cameras, the gate on the realtime start, and the "Not now" of the hardware tools. No camera opens and no test calls
skellycam's real certify. The last tests run skellycam's real gate with a stand-in detection and a stand-in record: they
read no device.
"""
import json
import multiprocessing
import threading
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from skellycam.core.ipc.process_management.managed_worker import WorkerMode
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry

from freemocap import certify_values
from skellycam.certify_app.quick_check import StartRefused
from skellycam.certify_app.state import PipelineHold

LABEL, TWIN = "cam.media-foundation.046d-085c.0", "cam.media-foundation.046d-085c.1"
MODEL = {"device": "046d:085c", "product": "C922 Pro Stream Webcam", "name": "Logitech C922", "label": LABEL,
         "camera_ids": ["a", "b"], "not_now": True}


FLAG = multiprocessing.Value("b", False, lock=False)  # skellycam's kill flag has no lock: beartype must take it


@pytest.fixture
def base(tmp_path, monkeypatch):
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path))
    return tmp_path


# - the start route -

def test_check_now_with_an_open_group_is_refused_with_the_close_text(base):
    from freemocap.system.certify.checks import QuickCheckManager
    manager = QuickCheckManager(global_kill_flag=FLAG, worker_registry=WorkerRegistry(global_kill_flag=FLAG, worker_mode=WorkerMode.PROCESS))
    with pytest.raises(StartRefused) as refused:
        manager.start(pair=None, seconds_estimate=30, holds=lambda: (PipelineHold("cameras", "g1"),), cameras=[LABEL],
                      only_cameras=True)
    assert refused.value.status == 409 and refused.value.detail["code"] == "pipelines-running"
    assert "the open cameras (press Close to turn them off)" in refused.value.detail["message"]
    assert manager.run is None


# - freemocap's hold of the wedged cameras -

class FakeCameraManager:
    """skellycam's `CameraGroupManager` as the hook uses it. Two cameras of one model: rule (a) gives both."""

    def __init__(self):
        self.calls = []

    def refresh_checked(self):
        self.calls.append(("refresh_checked",))

    def camera_ids_for_labels(self, labels):
        self.calls.append(("camera_ids_for_labels", labels, threading.current_thread() is threading.main_thread()))
        return {"camera-id-a", "camera-id-b"} if labels is None or labels else set()

    def hold_hung(self, camera_ids):
        self.calls.append(("hold_hung", set(camera_ids)))


@pytest.mark.parametrize(("end", "calls"), [
    ({"wedged_ids": ["camera-id-a"], "wedged_labels": [LABEL], "selected": [LABEL], "stopped_badly": False},
     [("hold_hung", {"camera-id-a"}), ("refresh_checked",)]),  # (b): the ids as they are, not the twin
    ({"wedged_ids": None, "wedged_labels": [LABEL], "selected": [LABEL], "stopped_badly": False},
     [("camera_ids_for_labels", [LABEL]), ("hold_hung", {"camera-id-a", "camera-id-b"}), ("refresh_checked",)]),
    ({"wedged_ids": None, "wedged_labels": [], "selected": [LABEL], "stopped_badly": True},
     [("camera_ids_for_labels", [LABEL]), ("hold_hung", {"camera-id-a", "camera-id-b"}), ("refresh_checked",)]),
    ({"wedged_ids": [], "wedged_labels": [], "selected": None, "stopped_badly": True},
     [("camera_ids_for_labels", None), ("hold_hung", {"camera-id-a", "camera-id-b"}), ("refresh_checked",)]),
    ({"wedged_ids": [], "wedged_labels": [], "selected": [], "stopped_badly": True}, [("refresh_checked",)]),
    ({"wedged_ids": [], "wedged_labels": [], "selected": [LABEL], "stopped_badly": False}, [("refresh_checked",)]),
])
def test_freemocap_marks_the_cameras_again_and_holds_the_wedged_ones(monkeypatch, end, calls):
    cameras = FakeCameraManager()
    monkeypatch.setattr(certify_values, "_app", lambda: SimpleNamespace(camera_group_manager=cameras))
    thread = threading.Thread(target=certify_values._cameras_checked, args=(end,))  # as the refresh runs it
    thread.start()
    thread.join(5)
    assert [call[:2] for call in cameras.calls] == calls
    assert not any(call[2] for call in cameras.calls if call[0] == "camera_ids_for_labels"), "off the event loop thread"


def test_a_fault_of_the_record_does_not_lose_the_hold(monkeypatch):
    cameras = FakeCameraManager()
    cameras.refresh_checked = lambda: (_ for _ in ()).throw(OSError("the record"))
    monkeypatch.setattr(certify_values, "_app", lambda: SimpleNamespace(camera_group_manager=cameras))
    with pytest.raises(OSError):
        certify_values._cameras_checked({"wedged_ids": ["camera-id-a"], "wedged_labels": [], "selected": [LABEL],
                                         "stopped_badly": False})
    assert cameras.calls == [("hold_hung", {"camera-id-a"})]


def test_freemocap_gives_the_unchecked_models_of_skellycam(monkeypatch):
    cameras = SimpleNamespace(unchecked_models=lambda: [MODEL])
    monkeypatch.setattr(certify_values, "_app", lambda: SimpleNamespace(camera_group_manager=cameras))
    values = certify_values.certify_app()
    assert values.unchecked_cameras() == [MODEL] and values.cameras_checked is certify_values._cameras_checked


# - the realtime start -

REFUSAL = {"code": "camera-unchecked", "message": "Certify did not check these camera models on this computer: "
           "Logitech C922. Check them, or select Not now.",
           "models": [{"device": "046d:085c", "product": "C922 Pro Stream Webcam", "name": "Logitech C922",
                       "camera_ids": ["a"]}]}


def _realtime(monkeypatch, refusal=None, create=None):
    from freemocap.api.http.realtime import realtime_router
    from freemocap.core.pipeline.realtime.startup_status import RealtimeStartupStatus
    asked = []
    service = SimpleNamespace(
        camera_group_manager=SimpleNamespace(camera_groups={}, unchecked_refusal=lambda *args: asked.append(args) or refusal),
        create_or_update_realtime_pipeline=create or AsyncMock(), startup_status=RealtimeStartupStatus())
    monkeypatch.setattr(realtime_router, "get_freemocap_app", lambda: service)
    monkeypatch.setattr(realtime_router.logger, "api", lambda *args: None, raising=False)
    app = FastAPI()
    app.include_router(realtime_router.realtime_router, prefix="/freemocap")
    return TestClient(app), service, asked


CONFIGS = {"cameraConfigs": {"a": {"camera_id": "a", "camera_index": 0}}}


def test_the_realtime_start_is_refused_for_an_unchecked_model_before_it_begins(monkeypatch):
    client, service, _ = _realtime(monkeypatch, refusal=REFUSAL)
    response = client.post("/freemocap/realtime/apply", json=CONFIGS)
    assert response.status_code == 409 and response.json()["detail"] == REFUSAL
    service.create_or_update_realtime_pipeline.assert_not_called()
    (task,) = service.startup_status.tasks_snapshot()[1]
    assert task.status == "failed" and task.error == REFUSAL["message"]


def test_a_refusal_of_the_camera_create_in_a_race_is_its_409_not_a_500(monkeypatch):
    from skellycam.core.camera_group.camera_group import RequestRefused
    client, _, _ = _realtime(monkeypatch, create=AsyncMock(side_effect=RequestRefused(409, REFUSAL)))
    response = client.post("/freemocap/realtime/apply", json=CONFIGS)
    assert response.status_code == 409 and response.json()["detail"] == REFUSAL


def test_not_now_goes_to_the_check_and_to_the_camera_create(monkeypatch):
    client, service, asked = _realtime(monkeypatch)
    models = [{"device": "046d:085c", "product": None}]
    service.create_or_update_realtime_pipeline.return_value = SimpleNamespace()
    client.post("/freemocap/realtime/apply", json={**CONFIGS, "unchecked": "not-now", "not_now_models": models})
    assert asked[0][1:] == ("not-now", models)
    kwargs = service.create_or_update_realtime_pipeline.call_args.kwargs
    assert kwargs["unchecked"] == "not-now" and kwargs["not_now_models"] == models
    assert client.post("/freemocap/realtime/apply", json={**CONFIGS, "unchecked": "checked"}).status_code == 422


async def test_the_application_passes_the_answer_to_skellycams_create(monkeypatch):
    """Without the answer in the create, skellycam's own gate refuses again after "Not now"."""
    from freemocap.app.freemocap_application import FreemocapApplication
    from freemocap.core.pipeline.realtime.realtime_pipeline_config import RealtimePipelineConfig
    app = object.__new__(FreemocapApplication)
    app.startup_status = SimpleNamespace(phase=lambda name: None, stop_requested=threading.Event())
    app.realtime_pipeline_manager = SimpleNamespace(pipelines={})
    app.camera_group_manager = SimpleNamespace(create_or_update_camera_group=AsyncMock(side_effect=RuntimeError("stop")))
    models = [{"device": "046d:085c", "product": None}]
    with pytest.raises(RuntimeError):
        await app._apply_realtime_pipeline_steps(camera_configs={}, pipeline_config=RealtimePipelineConfig(), realtime_camera_ids=None,
                                                 unchecked="not-now", not_now_models=models)
    app.camera_group_manager.create_or_update_camera_group.assert_awaited_once_with(
        camera_configs={}, unchecked="not-now", not_now_models=models)


# - the hardware tools -

def test_a_hardware_tool_answers_the_gate_with_not_now_for_the_models_of_the_409(tmp_path):
    from freemocap.tools.hardware_validation.server_session import ApiClient, ApiResponseError
    client, sent = ApiClient("http://server.invalid", tmp_path), []

    def request(method, path, body=None, timeout_seconds=90.0):
        sent.append(body)
        if len(sent) == 1:
            raise ApiResponseError(409, json.dumps({"detail": REFUSAL}))
        return {"camera_configs": body["camera_configs"]}
    client.request = request
    assert client.apply_cameras({"a": {}}) == {"camera_configs": {"a": {}}}
    assert sent == [{"camera_configs": {"a": {}}}, {"camera_configs": {"a": {}}, "unchecked": "not-now",
                                                    "not_now_models": [{"device": "046d:085c",
                                                                        "product": "C922 Pro Stream Webcam"}]}]
    client.request = lambda *args, **kwargs: (_ for _ in ()).throw(ApiResponseError(409, '{"detail": "busy"}'))
    with pytest.raises(ApiResponseError):
        client.apply_cameras({"a": {}})


# - skellycam's real gate, with a stand-in detection and a stand-in record (no device is read) -

@pytest.fixture
def real_gate(monkeypatch):
    """skellycam's real `CameraGroupManager` with the switch on, one detected stand-in camera of an unchecked model, an
    empty record of checked models, and no device list."""
    from unittest.mock import MagicMock
    from skellycam.core.camera.capture import camera_checks
    from skellycam.core.camera_group import camera_group_manager as manager_module
    from skellycam.core.certify import catalog
    from skellycam.core.device_detection.detect_cameras_devices import CameraDeviceInfo
    record = SimpleNamespace(rows=[])
    monkeypatch.setattr(camera_checks, "read_rows", lambda path=None: list(record.rows))
    monkeypatch.setattr(camera_checks, "read_evidence", lambda path=camera_checks.EVIDENCE_PATH: [])
    monkeypatch.setattr(manager_module, "detect_available_cameras", lambda **kwargs: [])
    registry = MagicMock(spec=WorkerRegistry)
    registry.heartbeat_timestamp = multiprocessing.Value("d", 0.0)
    manager = manager_module.CameraGroupManager(global_kill_flag=multiprocessing.Value("b", False), worker_registry=registry)
    camera = CameraDeviceInfo(index=0, name="stand-in", path="stand-in", backend=catalog.system_backend(),
                              vendor_id=0xFEED, product_id=1, product="Stand-in Cam", modes_read=True)
    manager.detected_cameras = {camera.camera_id: camera}
    manager.ask_unchecked = True
    row = dict(device=catalog.device_key(camera), product=camera.product, backend=catalog.system_backend(), level="quick",
               os_key=camera_checks.current_os_key(), abi=camera_checks.current_abi(),
               platform=camera_checks.current_platform())
    return SimpleNamespace(manager=manager, camera=camera, record=record, row=row,
                           model={"device": catalog.device_key(camera), "product": camera.product})


def test_the_realtime_start_gives_the_409_of_skellycams_real_gate_and_not_now_passes_it(monkeypatch, real_gate):
    client, service, _ = _realtime(monkeypatch)
    service.camera_group_manager = real_gate.manager
    configs = {"cameraConfigs": {real_gate.camera.camera_id: {"camera_id": real_gate.camera.camera_id, "camera_index": 0}}}
    refused = client.post("/freemocap/realtime/apply", json=configs)
    assert refused.status_code == 409
    detail = refused.json()["detail"]
    assert detail["code"] == "camera-unchecked" and detail["message"]
    assert detail["models"] == [{**real_gate.model, "name": detail["models"][0]["name"], "camera_ids": [real_gate.camera.camera_id]}]
    service.create_or_update_realtime_pipeline.assert_not_called()
    answer = [{"device": model["device"], "product": model["product"]} for model in detail["models"]]
    client.post("/freemocap/realtime/apply", json={**configs, "unchecked": "not-now", "not_now_models": answer})
    service.create_or_update_realtime_pipeline.assert_called_once()  # the real gate let the answer through
    assert service.create_or_update_realtime_pipeline.call_args.kwargs["not_now_models"] == answer


def test_freemocaps_hold_reaches_skellycams_real_manager(monkeypatch, real_gate):
    monkeypatch.setattr(certify_values, "_app", lambda: SimpleNamespace(camera_group_manager=real_gate.manager))
    certify_values._cameras_checked({"wedged_ids": None, "wedged_labels": [], "selected": None, "stopped_badly": True})
    assert real_gate.camera.camera_id in real_gate.manager.hung_camera_ids, "a run that stopped badly holds each camera"


def test_the_installed_skellycam_has_the_calls_of_the_gate():
    """A guard: the agreed calls of skellycam's certify gate (ADR-E9BT; skellycam ADR-6M27)."""
    import inspect
    from skellycam.core.camera_group.camera_group import RequestRefused
    from skellycam.core.certify import run  # `skellycam.certify` hands its options to it; the conftest replaces that one
    from skellycam.core.camera_group.camera_group_manager import CameraGroupManager
    from skellycam.core.device_detection.device_notifications import DeviceNotifier
    assert {"unchecked", "not_now_models"} <= set(inspect.signature(CameraGroupManager.create_or_update_camera_group).parameters)
    assert {"unchecked", "not_now_models"} <= set(inspect.signature(CameraGroupManager.unchecked_refusal).parameters)
    assert {"cameras", "wedged_out"} <= set(inspect.signature(run.certify).parameters)
    assert "cameras" in inspect.signature(run.certify_plan).parameters
    for name in ("unchecked_models", "refresh_checked", "camera_ids_for_labels", "hold_hung", "device_changed"):
        assert callable(getattr(CameraGroupManager, name)), name
    assert "ask_unchecked" in CameraGroupManager.__dataclass_fields__
    assert callable(DeviceNotifier.start) and callable(DeviceNotifier.stop)
    assert RequestRefused(409, {"code": "camera-unchecked"}).detail == {"code": "camera-unchecked"}


# - the server start and stop -

async def test_the_lifespan_watches_the_devices_and_stops_the_watch_before_anything_closes(tmp_path, monkeypatch):
    """The lifespan starts skellycam's `DeviceNotifier` with a callback to `device_changed(removed)`, and its stop is the
    first step of the shutdown. A stand-in notifier: no device notification is registered."""
    import asyncio
    from unittest.mock import Mock
    from freemocap.app import app as app_module
    events = []

    class StandInNotifier:
        def __init__(self, on_change):
            self.on_change = on_change
            events.append("notifier-created")
            notifiers.append(self)

        def start(self):
            events.append("notifier-started")
            return True

        def stop(self):
            events.append("notifier-stopped")

    async def collector(app):
        try:
            await asyncio.Event().wait()
        except asyncio.CancelledError:
            events.append("collector-cancelled")
            raise

    async def outputs_closed():
        events.append("outputs-closed")

    async def cameras_closed(app):
        events.append("cameras-closed")

    notifiers = []
    cameras = SimpleNamespace(device_changed=lambda removed: events.append(("device-changed", removed)))
    application = SimpleNamespace(camera_group_manager=cameras, streaming_outputs=SimpleNamespace(aclose=outputs_closed),
                                  close=lambda: events.append("app-closed"))
    for name, value in {"logger": Mock(), "build_tracked_skeletons": Mock(), "_log_system_info": Mock(),
                        "get_default_freemocap_base_folder_path": lambda: str(tmp_path), "initialize_telemetry": Mock(),
                        "start_outbox_retry": Mock(), "shutdown_telemetry": Mock(), "DeviceNotifier": StandInNotifier,
                        "collect_task_progress": collector, "close_cameras_before_exit": cameras_closed,
                        "get_freemocap_app": lambda: application}.items():
        monkeypatch.setattr(app_module, name, value)
    app = FastAPI()
    app.state.global_kill_flag, app.state.fatal_error, app.state.port = SimpleNamespace(value=False), None, 0
    async with app_module.app_lifespan(app=app):
        await asyncio.sleep(0)  # the collector runs, so its cancel is an event
        assert events == ["notifier-created", "notifier-started"]
        notifiers[0].on_change(frozenset({"\\\\?\\usb#vid_feed"}))
        assert events[-1] == ("device-changed", frozenset({"\\\\?\\usb#vid_feed"}))
        events.clear()
    assert events == ["notifier-stopped", "collector-cancelled", "outputs-closed", "cameras-closed", "app-closed"]


@pytest.mark.parametrize("certify_on", [True, False])
def test_the_application_turns_on_skellycams_gate_of_an_unchecked_model_only_while_certify_is_on(monkeypatch, certify_on):
    """`FreemocapApplication.create` sets `ask_unchecked` of the camera manager to skellytracker's check rule, which
    follows certify (owner, 2026-12-17). Stand-in services: nothing starts."""
    from unittest.mock import Mock
    from freemocap.app import freemocap_application as application_module
    cameras = SimpleNamespace(ask_unchecked=False)
    for name in ("InferenceService", "RecordingAccess", "RealtimePipelineManager", "PosthocPipelineManager",
                 "SyncJobManager", "QuickCheckManager"):
        monkeypatch.setattr(application_module, name, Mock())
    monkeypatch.setattr(application_module, "get_or_create_camera_group_manager", lambda app: cameras)
    monkeypatch.setattr(application_module, "apply_check_rule", lambda: certify_on)
    made = []

    def stand_in_class(**fields):
        made.append(fields)
        return object.__new__(application_module.FreemocapApplication)

    app = FastAPI()
    app.state.global_kill_flag, app.state.worker_registry = FLAG, None
    application_module.FreemocapApplication.create.__func__(stand_in_class, app)
    assert cameras.ask_unchecked is certify_on and made[0]["camera_group_manager"] is cameras
