"""The shared certify folder `freemocap/certify_app` with the values of a second app that is not freemocap (C12).

SkellyCam copies the folder and gives its own `CertifyApp`. These tests give a stand-in app, "CamApp", with one package
and no skellytracker, and check that the folder takes each value from it: its name, its data folder, its platform key,
its versions, its lock, its relay values, its plans, its job and its texts.
"""
import dataclasses
import json
import multiprocessing
import threading
import uuid
from types import SimpleNamespace
from typing import get_type_hints

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from skellycam.core.ipc.process_management.managed_worker import WorkerMode
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry

from freemocap.certify_app import app as app_module
from freemocap.certify_app import relay, report_store, start_check
from freemocap.certify_app.app import CertifyApp
from freemocap.certify_app.quick_check import CheckManager, StartRefused
from freemocap.certify_app.state import CertificationHost, CertificationRun, CertifyState, PipelineHold, to_plain

KEY = "ubuntu-24.04-x86_64"
PLAN = {"package": "camapp", "seconds_estimate": 20, "total": 2, "risks": [], "downloads": [], "system_changes": [],
        "details": {"checks": ["detect", "record"]}}


def camapp_job(progress, cancel, wrap, **options):  # module-level: a check child imports it
    return start_check.run_start_check(progress, cancel, (start_check.PackageRun("camapp", passes, keep_report=True),))


def passes(level, progress, cancel, earlier):
    return {"schema": "skellycertify.report/1.13.0-alpha.2", "id": str(uuid.uuid4()), "kind": level,
            "package": {"name": "camapp"}, "created_utc": "2026-12-14T10:00:00Z",
            "checks": [{"name": "detect", "result": "pass"}], "evidence": {"valid": True, "reasons": []}}


FLAG = multiprocessing.Value("b", False, lock=False)  # skellycam's kill flag has no lock: beartype must take it


@pytest.fixture
def camapp(tmp_path, monkeypatch):
    """CamApp's values, as `skellycam.certify_values.certify_app()` would give them; `values` changes one."""
    cameras = {"detected": True}
    manager = SimpleNamespace(started=[], holds=())

    def start(**options):
        manager.started.append(options)
        return CertificationRun(level=options.get("level", "quick"), seconds_estimate=options["seconds_estimate"])

    manager.start = start
    manager.cancel = lambda: None
    values = CertifyApp(
        name="camapp", display_name="CamApp", data_folder=lambda: tmp_path,
        app_block=lambda: {"name": "camapp", "version": "1.0.0", "commit": None},
        host_block=lambda: {"os": {"key": KEY, "label": "Ubuntu 24.04"}}, versions=lambda: {"camapp": "1.0.0"},
        own_identity=lambda full: ({"name": "camapp", "version": "1.0.0", "commit": None, "tree_modified": None}, [], {}),
        interrupted_media=lambda checks: [], own_reason_texts={}, exception_text="The check stopped.",
        stores=lambda: {}, relay_url="", relay_url_env_var="CAMAPP_CERTIFY_RELAY_URL",
        relay_repository="example/camapp-reports", has_checks=lambda: True, jobs={"quick": camapp_job},
        plans=lambda level, **options: (PLAN,), manager=lambda: manager, holds=lambda: manager.holds,
        hung_cameras=lambda: [], wedged_cameras=lambda: {}, lock_condition=lambda: cameras["detected"])
    monkeypatch.setattr(app_module, "_app", values)
    monkeypatch.delenv("CAMAPP_CERTIFY_RELAY_URL", raising=False)
    return SimpleNamespace(values=values, cameras=cameras, manager=manager, folder=tmp_path,
                           replace=lambda **changes: monkeypatch.setattr(app_module, "_app",
                                                                         dataclasses.replace(app_module._app, **changes)))


def test_the_start_check_of_a_second_app_is_recorded_under_its_name_platform_and_folder(camapp):
    assert start_check.start_check_needed() is True
    assert camapp_job(lambda message: None, threading.Event(), None)[:2] == ("start", (("camapp", "pass", None),))
    record = json.loads((camapp.folder / "certify" / "start-check.json").read_text(encoding="utf-8"))
    assert (record["platform"], record["results"], record["versions"]) == (KEY, [["camapp", "pass", None]],
                                                                          {"camapp": "1.0.0"})
    assert start_check.stored_record() == (KEY, True)
    assert start_check.start_check_needed() is False and start_check.start_check_needed(full=True) is False
    (row,) = report_store.pending_reports()
    assert row["package"] == "camapp" and (camapp.folder / "certify" / "reports" / f"{row['report_id']}.json").exists()
    assert [item["report_id"] for item in relay.hand_in_reports()] == [row["report_id"]]  # no other store


def test_the_lock_is_an_option_with_a_condition_of_the_app(camapp):
    """C8: CamApp locks only while a camera is detected; an app can turn the lock off. The full benchmark's gate stays."""
    assert start_check.start_check_needed() is True
    camapp.cameras["detected"] = False
    assert start_check.start_check_needed() is False and start_check.start_check_needed(full=True) is True
    camapp.cameras["detected"] = True
    camapp.replace(lock_on_new_platform=False)
    assert start_check.start_check_needed() is False and start_check.start_check_needed(full=True) is True
    camapp.replace(lock_on_new_platform=True, reviewed_rows=({"platform": KEY, "kind": "full"},))
    assert start_check.start_check_needed() is False


def test_the_relay_values_are_the_apps(camapp, monkeypatch):
    assert relay.relay_url() == "" and relay.reporting_enabled() is False
    monkeypatch.setenv("CAMAPP_CERTIFY_RELAY_URL", "http://127.0.0.1:9/")
    assert relay.relay_url() == "http://127.0.0.1:9" and relay.reporting_enabled() is True
    assert relay.issue_url_or_none("https://github.com/example/camapp-reports/issues/4") is not None
    assert relay.issue_url_or_none("https://github.com/domisjustanumber/skellycertify/issues/4") is None


def test_a_refusal_names_the_app_and_its_claim_kinds(camapp):
    flag = multiprocessing.Value("b", False, lock=False)  # skellycam's kill flag has no lock: beartype must take it
    manager = CheckManager(global_kill_flag=flag, worker_registry=WorkerRegistry(global_kill_flag=flag,
                                                                                 worker_mode=WorkerMode.PROCESS),
                           read_status=lambda: (CertificationHost("h", "Ubuntu 24.04"), (), None, ()))
    with pytest.raises(StartRefused) as refused:
        manager.refuse_pipeline_start("cameras")
    assert refused.value.detail["message"] == "CamApp is still starting; try again in a moment."
    manager.refresh()  # the first status read: the start check is needed here
    with pytest.raises(StartRefused) as refused:
        manager.refuse_pipeline_start("realtime")
    assert refused.value.detail["message"] == "CamApp must finish its system checks before processing can start."
    camapp.replace(gated_kinds={"cameras": "the cameras"})
    manager.refuse_pipeline_start("realtime")  # not a kind of CamApp's lock
    state = manager.shared_state((PipelineHold("cameras", "c1"),))
    assert isinstance(state, CertifyState) and state.start_required and state.gpu_held_by == (PipelineHold("cameras", "c1"),)


def test_each_parameter_that_takes_the_apps_kill_flag_takes_a_flag_with_no_lock():
    """skellycam makes its kill flag with `Value("b", False, lock=False)`, a ctypes value, not a `Synchronized`."""
    from beartype.door import is_bearable
    from freemocap.certify_app import quick_check
    flag = multiprocessing.Value("b", False, lock=False)
    for function in (quick_check._backend_beats, quick_check.CheckJob.create, quick_check.CheckJob._run, CheckManager):
        assert is_bearable(flag, get_type_hints(function)["global_kill_flag"]), function


def test_the_routes_give_the_apps_plans_and_start_its_job(camapp):
    from freemocap.certify_app.quick_check_router import quick_check_router
    app = FastAPI()
    app.include_router(quick_check_router)
    client = TestClient(app)
    assert client.get("/certify/start_check/plan").json()["packages"][0]["checks"] == ["detect", "record"]
    answer = client.post("/certify/start_check")
    assert answer.status_code == 202 and answer.json()["seconds_estimate"] == 20
    (options,) = camapp.manager.started
    assert options["pair"] is None and options["holds"]() == () and options["blender_exe_path"] is None
    camapp.replace(hung_cameras=lambda: ["2"])
    answer = client.post("/certify/start_check")
    assert answer.status_code == 409 and answer.json()["detail"]["message"].endswith("start CamApp again.")
    camapp.replace(hung_cameras=lambda: [], wedged_cameras=lambda: {"7": ("", "hung")})
    answer = client.post("/certify/start_check")
    assert answer.status_code == 409 and answer.json()["detail"]["code"] == "camera-wedged"


def test_the_shared_state_has_the_field_names_and_types_of_freemocaps_certification_object():
    """C11: the folder's state is part of freemocap's `certification` object, with the same names and the same
    encoding, so the wire shape does not change."""
    from freemocap.core.streaming.message_model import CertificationSnapshot
    snapshot, shared = get_type_hints(CertificationSnapshot), get_type_hints(CertifyState)
    assert {name: snapshot.get(name) for name in shared} == shared
    state = CertifyState(gpu_held_by=(PipelineHold("cameras", "c1"),), start_required=True)
    assert to_plain(state)["gpu_held_by"] == [{"kind": "cameras", "id": "c1"}]
    whole = CertificationSnapshot(**{name: getattr(state, name) for name in shared})
    assert {name: value for name, value in to_plain(whole).items() if name in shared} == to_plain(state)


def wedges(level, progress, cancel, earlier):
    return {**passes(level, progress, cancel, earlier), "cleanup": [
        {"name": "release:cam.v4l2.046d-085c.0", "result": "fail", "reason": "camera-wedged", "module": "C922"}]}


def test_check_now_of_a_second_app_writes_no_record_and_lists_its_models_and_its_wedged_cameras(camapp):
    """ADR-E9BT: CamApp's unchecked models in the state, its camera-only run, and its end hook."""
    model = {"device": "046d:085c", "product": None, "name": "C922", "label": "cam.v4l2.046d-085c.0",
             "camera_ids": ["c"], "not_now": False}
    ended = []
    camapp.replace(unchecked_cameras=lambda: [model], cameras_checked=ended.append)
    held = {"c"}
    result = start_check.run_start_check(None, threading.Event(), (
        start_check.PackageRun("camapp", wedges, keep_report=True, cameras=True, wedged_out=held),), only_cameras=True)
    assert not (camapp.folder / "certify" / "start-check.json").exists()
    assert result[2] == {"wedged_ids": ["c"], "wedged_labels": ["cam.v4l2.046d-085c.0"], "stopped_badly": False}
    manager = CheckManager(global_kill_flag=FLAG, worker_registry=WorkerRegistry(global_kill_flag=FLAG, worker_mode=WorkerMode.PROCESS),
                           read_status=lambda: (CertificationHost(), (), None, ()), read_start_needed=lambda: False)
    manager.refresh()
    assert to_plain(manager.shared_state(()))["unchecked_cameras"] == [model]
    CheckManager._cameras_checked(["cam.v4l2.046d-085c.0"], result)
    assert ended == [{**result[2], "selected": ["cam.v4l2.046d-085c.0"]}]
