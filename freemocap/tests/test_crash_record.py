"""The crash record of a certify run: written while a check runs, removed after an ordinary end, and found at launch or
after a dead child it becomes an incomplete report, the crashed pair's failure, and nothing that runs again."""
import json
import multiprocessing
import os
import time

import pytest
from skellycam.core.ipc.process_management.managed_worker import WorkerMode
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry

from freemocap import certification
from freemocap.core.streaming.message_model import CertificationPair, CertificationResult, StartCheckResult
from freemocap.certify_app import crash_record, start_check
from freemocap.system.certify import checks
from freemocap.system.certify.checks import QuickCheckManager
from freemocap.certify_app.relay import report_file_for

EP, DEVICE = "fake-ep", "gpu:10de:2484:0"
LABEL = "fake-ep@10de-2484-0"
RUNNING = {"package": "skellytracker", "kind": "quick", "state": "running", "step": {"name": f"{LABEL}:video"},
           "checks": [{"name": "cpu:video", "result": "pass"}, {"name": "cpu:live", "result": "not-run"},
                      {"name": f"{LABEL}:probe", "result": "pass"}, {"name": f"{LABEL}:video", "result": None},
                      {"name": f"{LABEL}:live", "result": None}, {"name": LABEL, "result": None}],
           "done": 3, "total": 6, "seconds_left": 9}


def certify_until_cancelled(level, progress, cancel, **options):
    progress(RUNNING)
    while not cancel.is_set():
        time.sleep(0.05)
    return {"checks": [{"name": LABEL, "result": "not-run", "reason": "cancelled"}], "evidence": {"reasons": ["cancelled"]}}


def certify_crash(level, progress, cancel, **options):
    progress(RUNNING)
    time.sleep(1.0)  # the backend's refresh takes the message before the child dies
    os._exit(3)


@pytest.fixture
def failures(monkeypatch):
    calls = []
    monkeypatch.setattr(checks, "record_provider_failure", lambda check: calls.append(check))
    yield calls
    crash_record.remove()
    start_check.record_path().unlink(missing_ok=True)


def _manager(**options):
    flag = multiprocessing.Value("b", False)
    return QuickCheckManager(global_kill_flag=flag, worker_registry=WorkerRegistry(global_kill_flag=flag,
                             worker_mode=WorkerMode.PROCESS), read_status=lambda: ("host", (), None, ()),
                             read_start_needed=lambda: True, **options)


def _run_until_ended(manager, certify, until=lambda manager: False):
    manager.certify = certify
    manager.start(pair=CertificationPair(EP, DEVICE), detector_type="rtmpose",
                  seconds_estimate=None, holds=lambda: ())
    assert crash_record.read()["message"] is None  # written before the first check
    deadline = time.monotonic() + 60
    while manager.running and time.monotonic() < deadline:
        manager.refresh()
        if until(manager):
            manager.cancel()
        time.sleep(0.2)
    assert not manager.running


def _crashed_reports() -> dict:
    """Each interrupted run's report of freemocap's hand-in list, by id."""
    reports = (certification.read_report(row["report_id"]) for row in certification.pending_reports())
    return {report["id"]: report for report in reports if "interrupted" in report["evidence"]["reasons"]}


def _new_report(before: dict) -> dict:
    (report,) = [report for report_id, report in _crashed_reports().items() if report_id not in before]
    return report


def test_the_record_names_the_running_check_and_an_ordinary_end_removes_it(failures):
    manager = _manager()
    seen = []

    def running(manager):
        record = crash_record.read()
        if record and record["message"]:
            seen.append(record)
            return True
        return False

    before = _crashed_reports()
    _run_until_ended(manager, certify_until_cancelled, running)
    assert seen[0]["message"]["step"]["name"] == f"{LABEL}:video"
    assert seen[0]["pair"] == {"execution_provider": EP, "device_key": DEVICE} and seen[0]["level"] == "quick"
    assert crash_record.read() is None and not crash_record.path().exists()
    assert _crashed_reports().keys() == before.keys() and failures == []
    manager.shutdown()


def test_a_child_that_dies_keeps_the_same_record_as_a_crash_of_the_app(failures):
    manager, before = _manager(), _crashed_reports()
    _run_until_ended(manager, certify_crash)
    assert (manager.last_result.result, manager.last_result.reason) == ("crashed", "exit-code-3")
    assert not crash_record.path().exists()
    report = _new_report(before)
    crashed = next(check for check in report["checks"] if check["name"] == f"{LABEL}:video")
    # format 1.13.0, 5.8 rule 9: the exit code is the failure fact `exit_code`, not a number
    assert crashed == {"name": f"{LABEL}:video", "result": "fail", "reason": "crashed", "facts": {"exit_code": 3}}
    assert failures == [f"{LABEL}:video"]
    manager.shutdown()


def test_a_record_found_at_launch_is_an_incomplete_report_and_a_failure_of_its_pair_only(failures):
    crash_record.write({"level": "quick", "pair": {"execution_provider": EP, "device_key": DEVICE},
                        "created_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "message": RUNNING})
    before = _crashed_reports()
    manager = _manager()
    assert not crash_record.path().exists()
    assert manager.last_result == CertificationResult(EP, DEVICE, "fail", "crashed")
    assert not manager.running and manager.run is None  # nothing runs again by itself
    assert failures == [f"{LABEL}:video"]
    report = _new_report(before)
    assert [(check["name"], check["result"], check["reason"]) for check in report["checks"]] == [
        ("cpu:video", "pass", None), ("cpu:live", "not-run", "reason-lost"), (f"{LABEL}:probe", "pass", None),
        (f"{LABEL}:video", "fail", "crashed"), (f"{LABEL}:live", "not-run", "interrupted"), (LABEL, "not-run", "interrupted")]
    assert report["package"]["name"] == "skellytracker" and report["evidence"]["valid"] is False
    assert "test_media" not in report  # skellytracker's progress does not tell which file its checks read
    _, data, _ = report_file_for([report["id"]], None)
    text = data.decode("utf-8")
    assert "skellytracker" in text and "quick run · incomplete · not valid as evidence:" in text
    assert "| skellytracker | | The check stopped with an error. |" in text


def test_a_start_check_found_at_launch_releases_the_gated_starts(failures):
    message = {**RUNNING, "package": "freemocap", "step": {"name": "posthoc-session"},
               "checks": [{"name": "build-identity", "result": "pass"}, {"name": "posthoc-session", "result": None},
                          {"name": "blender", "result": None}]}
    crash_record.write({"level": "quick", "pair": None, "created_utc": "2026-11-20T10:00:00Z", "message": message})
    before = _crashed_reports()
    manager = _manager()
    manager.refresh()
    assert manager.start_results == (StartCheckResult("freemocap", "fail", "crashed"),)
    assert manager.start_released and not manager.start_required and not manager.running
    assert failures == ["posthoc-session"]  # no pair: `record_provider_failure` stores nothing for it (next test)
    report = _new_report(before)
    assert [check["result"] for check in report["checks"]] == ["pass", "fail", "not-run"]
    assert report["test_media"] == [certification._frames_media(None)]  # the crashed session had its frames (format 3.9)
    # a finished start check on this platform, of any version (ADR-KW7P); the report stays in the hand-in list
    record = json.loads(start_check.record_path().read_text(encoding="utf-8"))
    assert (record["platform"], record["results"]) == (start_check.platform_key(), [["freemocap", "fail", "crashed"]])
    assert start_check.start_check_needed() is False and start_check.start_check_needed(full=True) is start_check._has_checks()
    start_check.record_path().write_text(json.dumps({**record, "versions": {**record["versions"], "freemocap": "0.0.0"}}),
                                         encoding="utf-8")
    assert start_check.start_check_needed() is False, "a new version does not ask again"


def test_a_held_record_is_removed_after_a_short_retry_or_else_marked_as_ended(tmp_path, monkeypatch):
    """Another program (backup, sync, antivirus) can hold the file at the end of a check: `remove()` tries again for at
    most about 1 s, then marks the file as ended in place, so the next start records no interrupted run."""
    record = tmp_path / "running-check.json"
    monkeypatch.setattr(crash_record, "path", lambda: record)
    sleeps = []
    monkeypatch.setattr(crash_record.time, "sleep", sleeps.append)
    real_unlink, calls = type(record).unlink, []

    def unlink_held(self, missing_ok=False, fails=2):
        calls.append(self)
        if len(calls) <= fails:
            raise PermissionError(32, "The process cannot access the file because it is being used by another process")
        return real_unlink(self, missing_ok=missing_ok)

    crash_record.write({"level": "quick", "pair": None, "created_utc": "2026-11-20T10:00:00Z", "message": RUNNING})
    monkeypatch.setattr(type(record), "unlink", unlink_held)
    crash_record.remove()
    assert not record.exists() and sleeps == [0.1, 0.2]

    crash_record.write({"level": "quick", "pair": None, "created_utc": "2026-11-20T10:00:00Z", "message": RUNNING})
    calls.clear()
    sleeps.clear()
    monkeypatch.setattr(type(record), "unlink", lambda self, missing_ok=False: unlink_held(self, missing_ok, fails=99))
    crash_record.remove()
    assert len(calls) == 5 and sum(sleeps) <= 1.0
    assert json.loads(record.read_text(encoding="utf-8")) == {"ended": True} and crash_record.read() is None
    before = _crashed_reports()
    manager = _manager()  # the next start
    assert manager.start_results == () and manager.last_result is None and _crashed_reports().keys() == before.keys()
    manager.shutdown()
    crash_record.write({"level": "quick", "pair": None, "created_utc": "2026-11-20T10:00:00Z", "message": None})
    assert crash_record.read() is not None, "the next check writes its record over the ended one"

    monkeypatch.setattr(type(record), "unlink", real_unlink)
    with open(record, encoding="utf-8"):  # a real open handle: on Windows it refuses a delete, not a write
        crash_record.remove()
        assert crash_record.read() is None
    crash_record.remove()
    assert not record.exists()


CAMERA = {"package": "skellycam", "kind": "quick", "state": "running", "step": {"section": None, "name": "detect"},
          "checks": [{"section": None, "name": "detect", "result": None}], "done": 0, "total": 3, "seconds_left": None}


@pytest.mark.parametrize("message", [RUNNING, CAMERA, None], ids=["skellytracker", "skellycam", "no-message"])
def test_a_start_check_that_crashed_in_another_packages_part_is_a_finished_one(failures, message):
    """ADR-KW7P (owner, C5): a crash of the check child counts as finished in each package's part. skellycam runs
    first: a crash before any progress message is in its part, and its package is not known."""
    before = _crashed_reports()
    crash_record.write({"level": "quick", "pair": None, "created_utc": "2026-11-20T10:00:00Z", "message": message})
    manager = _manager()
    record = json.loads(start_check.record_path().read_text(encoding="utf-8"))
    assert record["results"] == [[message and message["package"], "fail", "crashed"]]
    assert start_check.start_check_needed() is False
    assert manager.start_released and not manager.start_required
    if message is CAMERA:
        report = _new_report(before)
        assert report["package"]["name"] == "skellycam" and report["checks"] == [
            {"name": "detect", "result": "fail", "reason": "crashed"}]


def test_a_crashed_gpu_check_is_skellytrackers_failed_quick_check_of_that_pair(monkeypatch):
    """By skellytracker's public `check_label` and `record_failed_pair`; skellytracker's own tests cover what it stores."""
    import skellytracker.certification as tracker
    from skellytracker.core.system import host as host_module
    monkeypatch.setattr(host_module, "gpu_device_keys", lambda host=None: (("gpu:10de:2484:0", None), ("gpu:10de:2204:0", None)))
    stored = []

    def record_failed_pair(execution_provider, device_key):
        if execution_provider == "gone":
            raise ValueError(execution_provider)
        stored.append((execution_provider, device_key))
    monkeypatch.setattr(tracker, "record_failed_pair", record_failed_pair)
    checks.record_provider_failure("cpu:video")  # no pair: nothing stored
    checks.record_provider_failure("posthoc-session")
    checks.record_provider_failure("fake-ep@10de-2484-0:video")
    checks.record_provider_failure("fake-ep@10de-9999-0")  # a GPU this system does not have
    checks.record_provider_failure("gone@10de-2204-0")  # skellytracker refuses it; logged, not raised
    assert stored == [("fake-ep", "gpu:10de:2484:0")]
