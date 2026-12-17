"""The full benchmark (fifth grilling, "Full benchmark"): its plan route for the consent step, its refusal before the start
check passed, the lock of every start while it runs, a cancel that leaves an incomplete report in the share list, and its
crash record at level full. Each package's `certify` is a stand-in: nothing is downloaded, no camera opens and the real
level full never runs."""
import contextlib
import multiprocessing
import os
import time
import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from skellycam.core.ipc.process_management.managed_worker import WorkerMode
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry

from freemocap import certification
from freemocap.core.streaming.message_model import CertificationHost, CertificationItem, CertificationRun, StartCheckResult
from freemocap.certify_app import crash_record
from freemocap.core.streaming.message_model import CertificationPair
from freemocap.certify_app.quick_check import (CAMERA_CANCEL_GRACE_SECONDS, CANCEL_GRACE_SECONDS, CheckJob, StartRefused,
                                              _counted, _ended)
from freemocap.system.certify import checks
from freemocap.system.certify.checks import QuickCheckManager, full_check_job
from freemocap.system.certify.checks import full_rows as _full_rows
from freemocap.certify_app.relay import hand_in_reports, report_file_for, report_incomplete

EP, DEVICE = "fake-ep", "gpu:10de:2484:0"
LABEL = "fake-ep@10de-2484-0"
CHECKS = ["cpu:video", "cpu:live", f"{LABEL}:probe", f"{LABEL}:video", f"{LABEL}:live", f"{LABEL}:pipeline-1",
          f"{LABEL}:jpeg", LABEL, "cpu:pipeline-1"]


def _message(step: str | None, done: int) -> dict:
    return {"package": "skellytracker", "kind": "full", "state": "running", "step": step and {"name": step},
            "checks": [{"name": name, "result": "pass" if index < done else None} for index, name in enumerate(CHECKS)],
            "done": done, "total": len(CHECKS), "seconds_left": 60}


def tracker_until_cancelled(level, progress, cancel, **options):
    """skellytracker's level full until a cancel, then its cancelled report in its own store, as `certify()` writes it."""
    assert level == "full" and set(options) == {"test_media_dir", "abandon"}  # nothing overrides the package's own staging
    progress(_message(f"{LABEL}:video", 3))
    while not cancel.is_set():
        time.sleep(0.05)
    from skellytracker.core.eps.certification import reports_dir
    report = {"schema": certification.SCHEMA, "id": str(uuid.uuid4()), "kind": "full",
              "package": {"name": "skellytracker", "version": "2.0.0", "commit": None, "tree_modified": None},
              "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "host": certification._host(),
              "checks": [{"name": name, "result": "pass" if index < 3 else "not-run", "reason": None if index < 3 else "cancelled",
                          "module": "CPU"} for index, name in enumerate(CHECKS)],
              "cleanup": [], "evidence": {"valid": False, "reasons": ["no-commit", "cancelled"]}}
    certification._write_json(reports_dir() / f"{report['id']}.json", report)
    return report


def tracker_crash(level, progress, cancel, **options):
    import os
    progress(_message(f"{LABEL}:pipeline-1", 5))
    time.sleep(1.0)  # the backend's refresh takes the message before the child dies
    os._exit(3)


def tracker_marks_its_report(level, progress, cancel, **options):
    """skellytracker's level full until a cancel, then a mark where its cancelled report would be written."""
    progress(_message(f"{LABEL}:video", 3))
    while not cancel.is_set():
        time.sleep(0.05)
    (Path(os.environ["FREEMOCAP_BASE_FOLDER"]) / "cancelled-report").write_text("written")
    return {}


def camera_passes(level, progress, cancel, **options):
    """skellycam's level full, which runs first: a stand-in, so that no test opens a camera (ADR-7RFY). It sends no
    progress, so the rows stay skellytracker's and freemocap's."""
    assert level == "full" and set(options) == {"test_media_dir", "recording_folder", "abandon", "opencv_checks", "wedged_out"}
    return {"checks": [{"name": "detect", "result": "pass"}], "evidence": {"reasons": []}}


def own_stand_in(level, progress, cancel, **options):
    """freemocap's level full in the job's child: a stand-in, so that no test runs the real one (it downloads the sample)."""
    return {"checks": [], "evidence": {"reasons": []}}


OWN_CHECKS = ["data-folder", "recording", "posthoc:cpu", "blender"]


def tracker_passes(level, progress, cancel, **options):
    """skellytracker's level full that passes: its last progress message has every check ended."""
    progress({**_message(None, len(CHECKS)), "state": "done"})
    return {"checks": [{"name": name, "result": "pass"} for name in CHECKS], "evidence": {"reasons": []}}


class SlowToSend:
    """Sent as 0 after a second: the progress queue's feeder thread is still sending it when the result is put."""
    def __reduce__(self):
        time.sleep(1.0)
        return int, (0,)


def own_passes_and_returns_at_once(level, progress, cancel, **options):
    """freemocap's level full that passes; its last progress message (every check ended) goes right before its return
    and is slow to send, so the child puts the result on its other queue while that message is still being sent."""
    for done in range(len(OWN_CHECKS) + 1):
        last = done == len(OWN_CHECKS)
        progress({"package": "freemocap", "kind": level, "state": "done" if last else "running", "step": None,
                  "checks": [{"name": name, "result": "pass" if index < done else None} for index, name in enumerate(OWN_CHECKS)],
                  "done": done, "total": len(OWN_CHECKS), "seconds_left": SlowToSend() if last else None})
    return {"checks": [{"name": name, "result": "pass"} for name in OWN_CHECKS], "evidence": {"reasons": []}}


def tracker_until_abandoned(level, progress, cancel, *, abandon, **options):
    """skellytracker's level full until the abandon of a dead backend, then a mark that its clean-up ran (format 2.4)."""
    progress(_message(f"{LABEL}:video", 3))
    while not abandon.is_set():
        time.sleep(0.05)
    (Path(os.environ["FREEMOCAP_BASE_FOLDER"]) / "abandoned").write_text("stopped")
    return {"checks": [], "evidence": {"reasons": ["abandoned"]}}


def own_until_abandoned(level, progress, cancel, *, abandon, **options):
    """freemocap's level full until the abandon of a dead backend, then a mark that it stopped by itself (format 2.4)."""
    progress({"package": "freemocap", "kind": level, "state": "running", "step": {"name": "data-folder"},
              "checks": [{"name": name, "result": None} for name in OWN_CHECKS], "done": 0, "total": 4, "seconds_left": None})
    while not abandon.is_set():
        time.sleep(0.05)
    (Path(os.environ["FREEMOCAP_BASE_FOLDER"]) / "abandoned").write_text("stopped")
    return {"checks": [], "evidence": {"reasons": ["cancelled"]}}


def backend_that_dies(pids, certify=tracker_marks_its_report, own_certify=own_stand_in, package="skellytracker"):
    """A backend that starts the full benchmark's child and dies while `package`'s certify() runs."""
    from skellylogs.handlers.websocket_log_queue_handler import create_websocket_log_queue
    create_websocket_log_queue()  # as the backend does at its start
    flag = multiprocessing.Value("b", False)
    job = CheckJob.create(pair=None, level="full", target=full_check_job, global_kill_flag=flag,
                          worker_registry=WorkerRegistry(global_kill_flag=flag, worker_mode=WorkerMode.PROCESS),
                          options=dict(remove_data=False, certify=certify, own_certify=own_certify,
                                       camera_certify=camera_passes))
    job.start()
    while job.progress_subscription.get(timeout=120).get("package") != package:  # that certify() runs
        pass
    pids.put(job.worker.pid)
    time.sleep(0.5)  # the queue's feeder hands the pid over before the exit
    os._exit(9)


@pytest.fixture
def base(tmp_path, monkeypatch):
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path))  # a spawn child inherits it
    monkeypatch.setenv("FREEMOCAP_TEST_MEDIA_DIR", str(tmp_path / "test-media"))
    return tmp_path


@pytest.fixture
def failures(monkeypatch):
    calls = []
    monkeypatch.setattr(checks, "record_provider_failure", lambda check: calls.append(check))
    yield calls
    crash_record.remove()


def _manager(certify, needed=False):
    flag = multiprocessing.Value("b", False)
    items = (CertificationItem(execution_provider=EP, label="Fake EP", device_key=DEVICE, device_name="GPU 1"),)
    return QuickCheckManager(global_kill_flag=flag, worker_registry=WorkerRegistry(global_kill_flag=flag, worker_mode=WorkerMode.PROCESS),
                             read_status=lambda: (CertificationHost(), items, None, ()), read_start_needed=lambda: needed,
                             certify=certify, own_certify=own_stand_in, camera_certify=camera_passes)


def _start(manager, remove_data=True):
    return manager.start(pair=None, detector_type="rtmpose", seconds_estimate=333,
                         holds=lambda: (), level="full", remove_data=remove_data)


def _wait(manager, until, seconds=60):
    deadline = time.monotonic() + seconds
    while not until() and time.monotonic() < deadline:
        time.sleep(0.2)
        manager.refresh()
    assert until()


def test_the_progress_has_one_row_per_ep_and_gpu_with_its_state_and_result():
    items = (CertificationItem(execution_provider=EP, label="Fake EP", device_key=DEVICE),)
    rows = _full_rows(_message(f"{LABEL}:live", 4), items)
    assert [(row.name, row.execution_provider, row.device_key, row.state, row.result) for row in rows] == [
        ("cpu", "cpu", None, "partly-done", None), (LABEL, EP, DEVICE, "running", None)]  # the CPU's timings come later
    assert _full_rows(_message(None, 0), items)[0].state == "waiting"
    ended = {**_message(None, len(CHECKS)), "state": "done"}
    ended["checks"][3]["result"] = "fail"  # its video check failed; the EP check gives the row's result
    ended["checks"][7]["result"] = "fail"
    assert [(row.state, row.result) for row in _full_rows(ended, items)] == [("done", "pass"), ("done", "fail")]
    # from format 1.11.0 the roll-up check of a pair is `<label>:pair` (skellycertify ADR-J96E). It stays in the row
    # of its label and gives the result of the row: here `pass`, although the video check of the pair failed.
    renamed = {**ended, "checks": [{"name": f"{LABEL}:pair", "result": "pass"} if check["name"] == LABEL else check
                                   for check in ended["checks"]]}
    assert [(row.name, row.state, row.result) for row in _full_rows(renamed, items)] == [
        ("cpu", "done", "pass"), (LABEL, "done", "pass")]
    reported ={**_message(None, len(CHECKS)), "state": "done"}
    reported["checks"][6]["result"] = reported["checks"][8]["result"] = "fail"  # a JPEG check and a CPU timing (owner, Q62)
    assert [(row.state, row.result) for row in _full_rows(reported, items)] == [("done", "pass"), ("done", "pass")]
    # freemocap's checks: a row each, its benchmark of a pair named by the pair, apart from skellytracker's by its package
    names = ["data-folder", "recording", f"posthoc:{LABEL}", "posthoc:cpu", "blender"]
    own = _full_rows({"package": "freemocap", "state": "running", "step": {"name": "posthoc:cpu"},
                      "checks": [{"name": name, "result": "pass" if index < 3 else None} for index, name in enumerate(names)]},
                     items)
    assert [(row.package, row.name, row.execution_provider, row.device_key, row.state, row.result) for row in own] == [
        ("freemocap", "data-folder", None, None, "done", "pass"), ("freemocap", "recording", None, None, "done", "pass"),
        ("freemocap", f"posthoc:{LABEL}", EP, DEVICE, "done", "pass"), ("freemocap", "posthoc:cpu", "cpu", None, "running", None),
        ("freemocap", "blender", None, None, "waiting", None)]
    assert len(own) == _counted({"checks": [{"name": name} for name in names]})[1], "a row for each counted check"
    camera = _full_rows({"package": "skellycam", "state": "running", "step": {"name": "detect"}, "checks": [
        {"name": "detect", "result": "pass"}, {"name": "cam.media-foundation.046d-085c.0:rate", "result": None},
        {"name": "session:exit", "result": None}]}, items)  # skellycam's checks: one row, named by the package
    assert [(row.package, row.name, row.execution_provider, row.state) for row in camera] == [
        ("skellycam", "skellycam", None, "running")]


def test_the_count_of_checks_counts_what_the_plan_counts_and_never_passes_its_total():
    """Format 1.10.0, 2.6: skellytracker's plan `total` counts each row of its `checks`, also each `<label>:jpeg:<name>`
    row and the `not-run` rows of a pair that cannot run (`details.not_run`), but no `<check>:exit` row, which the run
    writes only after an event."""
    other = "fake-ep@1002-73bf-0"  # a pair the plan lists in `details.not_run`
    message = _message(None, len(CHECKS))
    jpeg = message["checks"].index({"name": f"{LABEL}:jpeg", "result": "pass"}) + 1
    message["checks"][jpeg:jpeg] = [{"name": f"{LABEL}:jpeg:{part}.{index}", "result": "pass"}
                                    for part in ("cpu_decode", "gpu_decode") for index in range(33)]
    message["checks"] += [{"name": f"{LABEL}:video:exit", "result": "record-only"},
                          *({"name": name, "result": "not-run"} for name in (f"{other}:probe", f"{other}:video", other))]
    planned = len(CHECKS) + 66 + 3  # the plan's `total`: the rows, the JPEG rows and the rows of the pair that cannot run
    assert _counted(message) == (planned, planned)
    assert _counted(_message(f"{LABEL}:video", 3)) == (3, len(CHECKS))


def test_the_checks_a_cancel_stopped_read_cancelled_and_the_rest_keep_how_they_ended():
    message = {"package": "freemocap", "state": "running", "step": {"name": "posthoc:cpu"}, "checks": [
        {"name": "data-folder", "result": "pass"}, {"name": "posthoc:other", "result": "not-run"},
        {"name": "posthoc:cpu", "result": None}, {"name": "blender", "result": None}]}
    ended = lambda crashed, cancelled: [(row.name, row.result, row.reason) for row in _full_rows(_ended(message, crashed, cancelled), ())]  # noqa: E731
    assert ended(False, {"posthoc:cpu", "blender"}) == [("data-folder", "pass", None), ("posthoc:other", "not-run", None),
                                                        ("posthoc:cpu", "not-run", "cancelled"), ("blender", "not-run", "cancelled")]
    assert ended(True, ()) == [("data-folder", "pass", None), ("posthoc:other", "not-run", None), ("posthoc:cpu", "fail", None),
                               ("blender", "not-run", None)], "after a crash: failed and not run, as before"


def test_the_full_benchmark_is_refused_until_the_start_check_passed(base):
    manager = _manager(tracker_until_cancelled, needed=True)
    try:
        with pytest.raises(StartRefused) as refused:
            _start(manager)  # before the first status read
        manager.refresh()
        manager.start_released = True  # a start check that failed releases the UI, but did not pass
        with pytest.raises(StartRefused) as refused:
            _start(manager)
        assert refused.value.detail == {"code": "start-check-not-passed",
                                        "message": "The full benchmark can start once the start check has passed on this system."}
        assert not manager.running and manager.run is None
    finally:
        manager.shutdown()


def test_after_a_check_that_did_not_pass_the_app_is_released_but_the_full_benchmark_is_refused(base):
    """Owner, Q79: a finished start check whose freemocap row did not pass releases the app but is no pass (ADR-KW7P);
    the server refuses with its sentence."""
    manager = _manager(tracker_until_cancelled)
    manager.read_full_needed = lambda: True
    try:
        manager.refresh()
        assert not manager.snapshot(()).start_required  # the app and the Certification button stay usable
        with pytest.raises(StartRefused) as refused:
            _start(manager)
        assert refused.value.detail == {"code": "start-check-not-passed",
                                        "message": "The full benchmark can start once the start check has passed on this system."}
        assert not manager.running and manager.run is None
    finally:
        manager.shutdown()


def test_every_start_is_refused_while_it_runs_and_a_cancel_leaves_an_incomplete_report_to_share(base, failures):
    manager = _manager(tracker_until_cancelled)
    before = {row["report_id"] for row in hand_in_reports()}
    try:
        manager.refresh()
        run = _start(manager)
        assert (run.level, run.items, run.seconds_estimate) == ("full", (), 333)
        assert crash_record.read()["level"] == "full"
        for kind in ("cameras", "recording", "realtime", "posthoc"):
            with pytest.raises(StartRefused) as refused:
                manager.claim(kind)
            assert refused.value.detail["code"] == "quick-check-running"
            assert refused.value.detail["message"] == (f"The full benchmark is running; the {kind} start was refused. "
                                                       "Start again when the check ends.")
        with pytest.raises(StartRefused, match="the quick check start was refused"):
            manager.start(pair=None, detector_type="rtmpose", seconds_estimate=1, holds=lambda: ())
        _wait(manager, lambda: manager.run is not None and manager.run.rows)
        snapshot = manager.snapshot(())
        assert snapshot.run.level == "full" and (snapshot.run.done, snapshot.run.total) == (3, len(CHECKS))
        assert [(row.name, row.state) for row in snapshot.run.rows] == [("cpu", "partly-done"), (LABEL, "running")]
        assert manager.cancel().state == "cancelling"  # the UI's lock ends at once
        _wait(manager, lambda: not manager.running)
        assert manager.full_results == (StartCheckResult("skellycam", "pass", None),
                                        StartCheckResult("skellytracker", "not-run", "cancelled"),
                                        StartCheckResult("freemocap", "not-run", "cancelled"))  # its benchmark did not start
        assert manager.snapshot(()).full_results == manager.full_results and manager.start_results == ()
        # The rows stay as the run ended, each done, in the server's state until the next full benchmark starts; the
        # pair that ran at the cancel reads cancelled.
        assert [(row.name, row.state, row.result, row.reason) for row in manager.snapshot(()).full_rows] == [
            ("cpu", "done", "pass", None), (LABEL, "done", "not-run", "cancelled")]
        assert not crash_record.path().exists() and failures == []
        manager.release(manager.claim("cameras"))  # the lock ended with the run
        (new,) = [row for row in hand_in_reports() if row["report_id"] not in before]
        assert (new["package"], new["kind"]) == ("skellytracker", "full")
        text = report_file_for([new["report_id"]], None)[1].decode("utf-8")
        assert "full run · incomplete · not valid as evidence:" in text  # the rest of its checks are `not-run`, `cancelled`
        assert report_incomplete(new["report_id"]), "the share list says incomplete by the same rule"
    finally:
        manager.shutdown()


def test_a_finished_run_keeps_every_counted_check_finished_in_its_rows(base, failures):
    """The child's last progress messages reach the backend before its result: the ended rows have each check's result,
    none left `not-run` by a message that was still in the progress queue when the result arrived."""
    manager = _manager(tracker_passes)
    manager.own_certify = own_passes_and_returns_at_once
    try:
        manager.refresh()
        _start(manager)
        _wait(manager, lambda: not manager.running)
        assert manager.full_results == (StartCheckResult("skellycam", "pass", None), StartCheckResult("skellytracker", "pass", None),
                                        StartCheckResult("freemocap", "pass", None))
        assert [(row.package, row.name, row.state, row.result) for row in manager.full_rows] == [
            ("skellytracker", "cpu", "done", "pass"), ("skellytracker", LABEL, "done", "pass"),
            *(("freemocap", name, "done", "pass") for name in OWN_CHECKS)]
    finally:
        manager.shutdown()


def test_a_crash_during_the_full_benchmark_keeps_its_report_and_fails_no_pair_for_a_timing(base, failures):
    manager = _manager(tracker_crash)
    try:
        manager.refresh()
        _start(manager)
        _wait(manager, lambda: not manager.running)
        assert manager.full_results == (StartCheckResult(None, "crashed", "exit-code-3"),)
        assert failures == [], "a crashed timing check does not fail its pair at level full"
        # the pair's crashed timing check fails its row; its EP check did not run
        assert [(row.name, row.state, row.result, row.reason) for row in manager.full_rows] == [
            ("cpu", "done", "pass", None), (LABEL, "done", "fail", None)]
        (row,) = [row for row in certification.pending_reports() if row["kind"] == "full"]  # kept in freemocap's folder
        assert row["package"] == "skellytracker", "the share list names the report's own package, not its folder's"
        assert next(new for new in hand_in_reports() if new["report_id"] == row["report_id"])["package"] == "skellytracker"
        report = certification.read_report(row["report_id"])
        assert ("interrupted" in report["evidence"]["reasons"]
                and next(check for check in report["checks"] if check["name"] == f"{LABEL}:pipeline-1")["reason"] == "crashed")
    finally:
        manager.shutdown()


@pytest.mark.parametrize(("step", "failed"), [(f"{LABEL}:probe", [f"{LABEL}:probe"]), (f"{LABEL}:video", [f"{LABEL}:video"]),
                                              (f"{LABEL}:jpeg", []), (f"{LABEL}:pipeline-1", [])])
def test_a_full_benchmark_found_at_launch_fails_its_pair_only_for_a_probe_or_video_check(base, failures, step, failed):
    crash_record.write({"level": "full", "pair": None, "created_utc": "2026-11-21T10:00:00Z",
                        "message": _message(step, CHECKS.index(step))})
    manager = _manager(tracker_until_cancelled)
    assert manager.full_results == (StartCheckResult("skellytracker", "fail", "crashed"),)
    assert manager.start_results == () and not manager.start_released, "the start check's state is not touched"
    assert failures == failed and not manager.running


def test_the_full_benchmark_routes_give_the_plans_in_run_order_and_start_with_the_clean_up_choice(monkeypatch, tmp_path):
    import skellycam
    import skellytracker
    from freemocap.certify_app import quick_check_router as module
    download = {"name": "test-video.mp4", "bytes": 12_000_000, "source": "https://media.example/v.mp4", "sha256": "ab" * 32}
    monkeypatch.setenv("FREEMOCAP_TEST_MEDIA_DIR", str(tmp_path))
    monkeypatch.setattr(certification, "_pairs", lambda: [])
    blender_paths = []
    monkeypatch.setattr(certification, "_blender_path", lambda path: blender_paths.append(path))
    monkeypatch.setattr(skellytracker, "certify_plan", lambda level, **options: {
        "package": "skellytracker", "kind": level, "seconds_estimate": 333, "total": 38, "risks": [], "downloads": [download],
        "system_changes": [], "questions": [], "details": {"checks": [LABEL, "openvino@8086-a780-0"],
                                                           "not_run": {"openvino@8086-a780-0": "ep-not-installed"}}})
    monkeypatch.setattr(skellycam, "certify_plan", lambda level, **options: {  # a stand-in: the real plan lists the cameras
        "package": "skellycam", "kind": level, "seconds_estimate": 390, "total": 14, "risks": ["A camera can stop."],
        "downloads": [], "system_changes": [], "questions": [], "details": {"checks": ["detect"]}})
    started = []

    def start(**kwargs):
        if kwargs["holds"]():
            raise StartRefused(409, {"code": "pipelines-running", "message": "busy", "gpu_held_by": []})
        started.append(kwargs)
        return CertificationRun(level=kwargs["level"], seconds_estimate=kwargs["seconds_estimate"])

    application = SimpleNamespace(holds=(), quick_checks=SimpleNamespace(start=start), camera_names={"cam-1": "Kiyo Pro"},
                                  camera_group_manager=SimpleNamespace(hung_camera_ids=set(), wedged={}))
    application.camera_group_manager.wedged_camera_ids = lambda: dict(application.camera_group_manager.wedged)
    application.pipeline_holds = lambda: application.holds
    monkeypatch.setattr("freemocap.app.freemocap_application.get_freemocap_app", lambda: application)
    app = FastAPI()
    app.include_router(module.quick_check_router)
    client = TestClient(app)
    monkeypatch.setenv("FREEMOCAP_CERTIFY_RELAY_URL", "")  # no relay address: reporting is off (ADR-3H7Y)
    for off in (client.get("/certify/full_benchmark/plan"),
                client.post("/certify/full_benchmark", json={"remove_data": True, "downloads": []})):
        assert (off.status_code, off.json()["detail"]["code"]) == (409, "reporting-off") and started == []
    monkeypatch.setenv("FREEMOCAP_CERTIFY_RELAY_URL", "http://127.0.0.1:9")
    plan = client.get("/certify/full_benchmark/plan", params={"blenderExePath": "C:/chosen/blender.exe"}).json()["packages"]
    own = certification.certify_plan("full", test_media_dir=str(tmp_path))  # no pair: data-folder, recording, blender
    assert [(row["package"], row["total"], row["seconds_estimate"]) for row in plan] == [
        ("skellycam", 14, 390), ("skellytracker", 38, 333), ("freemocap", 3, own["seconds_estimate"])]
    assert plan[0]["risks"] == ["A camera can stop."] and plan[0]["downloads"] == []
    assert plan[1]["downloads"] == [download] and plan[2]["downloads"] == own["downloads"] == [certification._download_item()]
    assert client.post("/certify/full_benchmark", json={}).status_code == 422  # the clean-up choice is always sent
    consented = [download["name"], own["downloads"][0]["name"]]
    application.holds = ("work",)
    refused = client.post("/certify/full_benchmark", json={"remove_data": True, "downloads": consented})
    # a StartRefused that the route does not catch: FastAPI answers it with its status and `{"detail": detail}`
    assert (refused.status_code, refused.json()) == (409, {"detail": {"code": "pipelines-running", "message": "busy",
                                                                      "gpu_held_by": []}})
    application.holds = ()
    application.camera_group_manager.hung_camera_ids.add("cam-1")
    hung = client.post("/certify/full_benchmark", json={"remove_data": True, "downloads": consented})
    assert hung.status_code == 409 and hung.json()["detail"]["code"] == "camera-not-responding"
    application.camera_group_manager.hung_camera_ids.clear()  # the camera was unplugged: the refusal ends
    application.camera_group_manager.wedged["cam-1"] = {"code": "stalled", "name": ""}
    wedged = client.post("/certify/full_benchmark", json={"remove_data": True, "downloads": consented})
    assert (wedged.status_code, wedged.json()["detail"]["code"], wedged.json()["detail"]["camera_ids"]) == (
        409, "camera-wedged", ["cam-1"]) and "Kiyo Pro" in wedged.json()["detail"]["message"] and started == []
    application.camera_group_manager.wedged.clear()  # a replug and a new apply: the refusal ends
    # The consent step listed only skellytracker's download (the sample archive was there then): nothing downloads unasked.
    changed = client.post("/certify/full_benchmark", json={"remove_data": True, "downloads": [download["name"]]})
    assert (changed.status_code, changed.json()["detail"]) == (409, {"code": "downloads-changed", "message":
        "The full benchmark now needs a download you did not agree to (freemocap_sample_data.zip); check the downloads and "
        "start again."}) and started == []
    accepted = client.post("/certify/full_benchmark", json={"remove_data": False, "blenderExePath": "C:/chosen/blender.exe",
                                                            "downloads": consented})
    assert accepted.status_code == 202 and accepted.json()["level"] == "full" and accepted.json()["rows"] == []
    assert (started[0]["level"], started[0]["remove_data"], started[0]["seconds_estimate"], started[0]["pair"]) == (
        "full", False, 390 + 333 + own["seconds_estimate"], None)  # the total of the plans' estimates
    assert started[0]["blender_exe_path"] == "C:/chosen/blender.exe" and blender_paths[0] == blender_paths[-1] ==         "C:/chosen/blender.exe", "the plan and the run use the Blender path chosen in settings"


def test_a_stop_waits_for_skellycams_part_with_its_own_grace():
    """skellycam restores the camera controls in the calling process: no kill before its bound (ADR-7RFY). It runs
    first, so with no progress yet its part can run."""
    joins, waits = [], []
    worker = SimpleNamespace(name="w", pid=None, is_alive=lambda: False, join=lambda timeout=None: joins.append(timeout),
                             mark_stopping=lambda: None, _reap=lambda: None)
    manager = object.__new__(QuickCheckManager)
    for pair, package in ((None, None), (None, "skellycam"), (None, "freemocap"), (CertificationPair(EP, DEVICE), None)):
        job = object.__new__(CheckJob)  # no child: __init__ checks for a real worker
        job.__dict__.update(shutdown_self_flag=multiprocessing.Value("b", False), worker=worker, pair=pair, package=package)
        manager.job = job
        waits.append(manager.camera_close_seconds)  # what `POST /shutdown` tells Electron to wait more (ADR-D5NG)
        job.end()
    assert joins == [CAMERA_CANCEL_GRACE_SECONDS, CAMERA_CANCEL_GRACE_SECONDS, CANCEL_GRACE_SECONDS, CANCEL_GRACE_SECONDS]
    assert waits == [CAMERA_CANCEL_GRACE_SECONDS, CAMERA_CANCEL_GRACE_SECONDS, None, None]
    manager.job = None
    assert manager.camera_close_seconds is None


def test_a_child_whose_backend_died_ends_by_itself_after_the_grace_and_writes_no_report(base):
    """The crash record is the one report of a crash of the app: the orphaned child does not cancel into a second one.
    A certify() that does not stop on `abandon` is ended after the cancel's grace."""
    _orphan(base, (), CANCEL_GRACE_SECONDS + 2)
    assert not (base / "cancelled-report").exists()


def test_a_child_whose_backend_died_abandons_skellytrackers_run_which_stops_by_itself(base):
    """Format 1.6.0, 2.4: skellytracker's certify() gets `abandon` too, stops as for a cancel (its clean-up runs), and the
    child ends."""
    _orphan(base, (tracker_until_abandoned,), 3 + 1)
    assert (base / "abandoned").exists(), "it stopped on the abandon, not by a kill"
    assert not (base / "cancelled-report").exists()


def test_a_child_whose_backend_died_abandons_freemocaps_run_which_stops_by_itself(base):
    """Format 1.6.0, 2.4: freemocap's own certify() gets `abandon`, stops as for a cancel and writes nothing; then the
    child ends."""
    _orphan(base, (tracker_passes, own_until_abandoned, "freemocap"), 3 + 1)
    assert (base / "abandoned").exists(), "it stopped on the abandon, not by a kill"


def _orphan(base, options: tuple, seconds: float) -> None:
    import psutil
    pids = multiprocessing.Queue()
    backend = multiprocessing.Process(target=backend_that_dies, args=(pids, *options))
    backend.start()
    pid = pids.get(timeout=180)
    backend.join(timeout=30)
    with contextlib.suppress(psutil.NoSuchProcess):
        child = psutil.Process(pid)
        try:
            child.wait(timeout=seconds)  # its watch polls every 0.2 s
        except psutil.TimeoutExpired:
            child.kill()
            pytest.fail("the orphaned child did not end by itself")


@pytest.mark.parametrize(("platform", "requested"), [("linux", True), ("darwin", True), ("win32", False)])
def test_the_full_plan_and_run_of_skellycam_get_the_same_opencv_checks_request(monkeypatch, tmp_path, platform, requested):
    """ADR-Z7EQ: macOS and Linux request skellycam's OpenCV checks, Windows does not; the plan and the run agree."""
    import sys
    import threading  # not multiprocessing: it needs the real platform
    import skellycam
    import skellytracker
    from freemocap.certify_app import quick_check_router as module
    from freemocap.certify_app import start_check
    monkeypatch.setattr(sys, "platform", platform)
    monkeypatch.setenv("FREEMOCAP_TEST_MEDIA_DIR", str(tmp_path))
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path))
    plan_calls, run_calls = [], []
    monkeypatch.setattr(skellycam, "certify_plan", lambda level, **options: plan_calls.append((level, options)) or {})
    monkeypatch.setattr(skellytracker, "certify_plan", lambda level, **options: {})
    monkeypatch.setattr(certification, "certify_plan", lambda level, **options: {"total": 0})  # no freemocap part
    module._raw_plans("full")
    module._raw_plans("quick")
    assert plan_calls == [("full", {"opencv_checks": requested}), ("quick", {"cameras": None})]

    def camera(level, progress, cancel, **options):
        run_calls.append((level, options.get("opencv_checks")))
        return {"checks": [], "evidence": {"reasons": []}}

    full_check_job(lambda message: None, threading.Event(), remove_data=False, camera_certify=camera,
                   certify=tracker_passes, own_certify=own_stand_in)
    assert run_calls == [("full", requested)]


def test_the_skellycam_row_of_a_full_run_carries_how_the_dialog_shows_its_cameras(monkeypatch, tmp_path):
    """The full benchmark table shows skellycam's cameras as the start check does (owner, Q317; ADR-3BJ7)."""
    import threading
    from freemocap.core.streaming.message_model import StartCheckCamera
    from freemocap.certify_app import start_check
    from freemocap.tests.test_start_check import camera_warned
    monkeypatch.setenv("FREEMOCAP_TEST_MEDIA_DIR", str(tmp_path))
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path))
    monkeypatch.setattr(certification, "certify_plan", lambda level, **options: {"total": 0})  # no freemocap part
    _, rows, _ = full_check_job(lambda message: None, threading.Event(), remove_data=False,
                             camera_certify=camera_warned, certify=tracker_passes, own_certify=own_stand_in)
    assert rows[0] == ("skellycam", "fail", "cam.0:rate", (), "warning", (StartCheckCamera("Logitech C922", "no-mjpg-mode"),))
