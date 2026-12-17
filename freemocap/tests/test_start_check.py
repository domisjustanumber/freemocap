"""The start check (F15 step 4): freemocap's own quick checks, the record of a finished start check and whether the UI
needs the check, the start check job in a real spawn child with stand-ins for each package's `certify` (no camera opens), and its
routes."""
import json
import multiprocessing
import re
import sys
import time
from types import SimpleNamespace

import pytest
from skellycam.core.camera.capture.failure_codes import WEDGE_CODES
from skellycam.core.ipc.process_management.managed_worker import WorkerMode
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry

from freemocap.core.streaming.message_model import CertificationHost
from freemocap import certification
from skellycam.certify_app import start_check
from skellycam.certify_app.quick_check import StartRefused
from freemocap.system.certify.checks import QuickCheckManager, start_check_job

PATH = re.compile(r"(?:\b[A-Za-z]:[\\/]|\\\\[^\\\s]|/(?:home|Users|root)/|~[\\/])")  # privacy rule 1


@pytest.fixture
def base(tmp_path, monkeypatch):
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path))  # a spawn child inherits it
    return tmp_path


@pytest.fixture
def no_blender(monkeypatch):
    monkeypatch.setattr(certification, "_blender", lambda cancelled, path=None: ("not-run", "not-installed", {"found": False}))


@pytest.fixture
def no_realtime(monkeypatch):
    monkeypatch.setattr(certification, "_realtime", lambda cancelled, media, test_media_dir: ("not-run", "models-missing", None))


@pytest.fixture
def no_sessions(monkeypatch, no_realtime):
    monkeypatch.setattr(certification, "_posthoc", lambda cancelled, cleanup, media, test_media_dir: ("not-run", "models-missing", None))


# - freemocap's own checks -

def test_the_quick_level_runs_its_nine_checks_in_order_and_obeys_the_report_format(base, no_blender, no_realtime):
    """The real checks, the post-hoc session on skellytracker's bundled frames and models included (about 10 s); the
    realtime session's real run is the `slow` test of test_certification_sessions.py."""
    messages = []
    report = certification.certify("quick", messages.append, None, ui_remote=False)
    assert [row["name"] for row in report["checks"]] == list(certification.QUICK_CHECKS)
    rows = {row["name"]: row for row in report["checks"]}
    assert rows["spawn-child"]["result"] == "pass" and rows["bundle-imports"]["result"] == "pass", rows
    assert rows["bundle-imports"]["numbers"] == {"failed": [], "from_bundle": None}  # not frozen
    assert rows["data-folder"]["result"] == "pass" and rows["data-folder"]["numbers"]["free_bytes"] > 0
    posthoc = rows["posthoc-session"]
    if posthoc["reason"] != "models-missing":  # an installed skellytracker without its model files
        assert (posthoc["result"], posthoc["reason"]) == ("pass", None), posthoc
        assert posthoc["numbers"]["frames"] == 3 and set(posthoc["numbers"]["execution_providers"]) == {"person", "wholebody"}
        assert report["test_media"] == [certification._frames_media(None)]
    assert report["cleanup"] == []
    assert [path.name for path in base.iterdir()] == ["certify"]  # the probe file and the session's work folder are gone
    assert [path.name for path in (base / "certify").iterdir()] == ["reports"]
    assert [path.name for path in (base / "certify" / "reports").iterdir()] == [f"{report['id']}.json"]
    assert rows["install-facts"]["result"] == "record-only" and rows["install-facts"]["numbers"]["ui_remote"] is False
    assert rows["preview-payload"]["result"] == "record-only" and rows["preview-payload"]["numbers"]["frame_sets"] == 10
    assert rows["build-identity"]["result"] in ("pass", "record-only")
    assert report["schema"] == certification.SCHEMA and report["kind"] == "quick"
    # format 1.6.0, 3.3: null while skellytracker's GPU query at the pin gives no shared memory
    assert all(gpu["shared_memory_bytes"] is None or gpu["shared_memory_bytes"] >= 0 for gpu in report["host"]["gpus"])
    # format 1.5.0: one `component` item for each check that ran, named as its check's `module`; format 1.6.0: a Blender
    # that is not installed is `skipped` with `not-installed`
    # format 1.13.0, 3.7: first the `platform` item, here `partial` as the stand-in realtime session did not run
    assert report["summary"] == [{"group": "platform", "name": "FreeMoCap", "device": None, "result": "partial"}] + [
        {"group": "component", "name": row["module"], "device": None, "result": row["result"]}
        for row in report["checks"] if row["result"] != "not-run"] + [
        {"group": "component", "name": "Blender", "device": None, "result": "skipped", "reason": "not-installed"}]
    assert [item["name"] for item in report["summary"]][:5] == [
        "FreeMoCap", "Build identity", "Child process", "Bundle imports", "Data folder"]
    assert report["package"]["name"] == "freemocap" and re.fullmatch(r"[0-9a-f-]{36}", report["id"])
    assert report["evidence"]["valid"] is (not report["evidence"]["reasons"])
    assert messages[0]["state"] == "starting" and messages[-1]["state"] == "done" and messages[-1]["done"] == 9
    assert not PATH.search(json.dumps(report)), "no path in a report (privacy rule 1)"
    assert certification.module_result(report) == ("pass", None)


def test_a_cancel_makes_every_check_not_run_and_the_run_not_a_pass(base, no_blender):
    cancel = multiprocessing.Event()
    cancel.set()
    report = certification.certify("quick", None, cancel)
    assert {(row["result"], row["reason"]) for row in report["checks"]} == {("not-run", "cancelled")}
    assert "cancelled" in report["evidence"]["reasons"]
    assert certification.module_result(report) == ("not-run", "cancelled")


def test_a_spawn_child_with_no_answer_stops_the_rest(base, no_blender, monkeypatch):
    monkeypatch.setattr(certification, "_spawn_imports", lambda cancelled, facts=None: (None, "crashed"))
    rows = {row["name"]: row for row in certification.certify("quick")["checks"]}
    assert (rows["spawn-child"]["result"], rows["spawn-child"]["reason"]) == ("fail", "crashed")
    assert {(rows[name]["result"], rows[name]["reason"]) for name in certification.QUICK_CHECKS[2:]} == {("not-run", "spawn-failed")}


def test_the_blender_check_uses_the_chosen_path_else_the_best_guess(tmp_path, monkeypatch):
    chosen = tmp_path / "blender.exe"
    chosen.write_text("")
    ran = []
    monkeypatch.setattr("freemocap.core.blender.runtime.run_external", lambda command, **kwargs: ran.append(command[0]) or
                        SimpleNamespace(stdout="Blender 4.2.1"))
    monkeypatch.setattr("freemocap.core.blender.runtime.get_best_guess_of_blender_path", lambda: None)
    assert certification._blender(lambda: False, str(chosen))[2]["version_major"] == 4 and ran == [str(chosen)]
    assert certification._blender(lambda: False)[:2] == ("not-run", "not-installed")  # no path chosen and no guess


def test_a_data_folder_that_cannot_be_written_fails_with_raised_and_the_class_name_as_a_fact(tmp_path, monkeypatch):
    """Format 1.13.0, 5.8 rule 9: `raised`, and the class name, the error number and the stage in `facts`."""
    blocked = tmp_path / "a-file"
    blocked.write_text("")
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(blocked))
    result, reason, numbers, facts = certification._data_folder()
    assert (result, reason, numbers) == ("fail", "raised", {})
    assert re.fullmatch(r"[A-Za-z]+Error", facts["error"]) and isinstance(facts["hresult" if sys.platform == "win32" else "errno"], int)
    assert facts["stage"] == "mkdir" and facts["stage"] in certification.DATA_FOLDER_STAGES


def test_the_quick_plan_counts_its_nine_checks_and_a_bad_level_raises(base):
    """The level full: test_recording_benchmark.py."""
    plan = certification.certify_plan("quick")
    assert plan["details"]["checks"] == list(certification.QUICK_CHECKS)
    # format 2.6: `total` counts the checks that run, and a quick plan has no risks and no download
    assert (plan["total"], plan["risks"], plan["downloads"]) == (9, [], [])
    assert certification.certify_plan("quick", ui_remote=True, blender_exe_path=None) == plan
    with pytest.raises(ValueError):
        certification.certify("medium")


def test_the_preview_payload_check_records_both_cases_and_a_slow_build_does_not_fail(monkeypatch):
    """`preview-payload`: the real payload builder on the stand-in ring, upright and rotated, with the ms and the bytes of
    one frame set. A time above the limit gives `over-frame-period`, and the result stays `record-only`."""
    media = []
    result, reason, numbers = certification._preview_payload(media)[:3]
    assert result == "record-only" and reason in (None, "over-frame-period")
    assert media == [certification._frames_media(None)]
    assert numbers["frame_sets"] == certification.PREVIEW_FRAMES and numbers["limit_ms"] == certification.PREVIEW_LIMIT_MS
    for case in ("upright", "rotated"):
        assert 0 < numbers[f"{case}_median_ms"] <= numbers[f"{case}_max_ms"]
        assert 0 < numbers[f"{case}_median_bytes"] <= numbers[f"{case}_max_bytes"]
    monkeypatch.setattr(certification, "PREVIEW_LIMIT_MS", 0)
    assert certification._preview_payload(media)[:2] == ("record-only", "over-frame-period")
    assert len(media) == 1  # the frames file is listed once


# - freemocap's own reports: kept with skellytracker's states (J13, J18) -

PASSED = ({"failed": [], "from_bundle": None}, None)


def test_each_quick_pass_of_certify_replaces_the_one_before(base, no_blender, no_sessions, monkeypatch):
    monkeypatch.setattr(certification, "_spawn_imports", lambda cancelled, facts=None: PASSED)
    certification.certify("quick")
    certification.certify("quick")
    assert len(certification.pending_reports()) == 1


def test_a_data_folder_that_cannot_be_written_still_gives_the_report(tmp_path, no_blender, no_sessions, monkeypatch):
    blocked = tmp_path / "a-file"
    blocked.write_text("")
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(blocked))
    monkeypatch.setattr(certification, "_spawn_imports", lambda cancelled, facts=None: PASSED)
    report = certification.certify("quick")
    assert {row["name"]: row["result"] for row in report["checks"]}["data-folder"] == "fail"


def test_import_freemocap_loads_no_certification_and_the_two_names_resolve_lazily():
    import subprocess
    import sys
    script = ("import sys, freemocap; assert 'freemocap.certification' not in sys.modules; "
              "from freemocap import certify, certify_plan; import freemocap.certification as c; "
              "assert certify is c.certify and certify_plan is c.certify_plan and freemocap.certify is c.certify")
    subprocess.run([sys.executable, "-c", script], check=True, timeout=120)


# - Whether the start check is needed -

def test_the_start_check_is_not_needed_when_no_packages_quick_plan_has_a_check_to_run(base, monkeypatch):
    import skellytracker
    monkeypatch.setenv("FREEMOCAP_CERTIFY_RELAY_URL", "http://127.0.0.1:9")  # with certify off nothing is needed
    tracker = {"package": "skellytracker", "total": 0, "details": {"checks": ["dml@x-0"], "not_run": {}}}
    monkeypatch.setattr(certification, "certify_plan", lambda level: {"package": "freemocap", "total": 0})
    monkeypatch.setattr(skellytracker, "certify_plan", lambda level: tracker)
    assert not start_check.start_check_needed(), "a plan's total counts, not its listed checks"
    tracker["total"] = 6
    assert start_check.start_check_needed()
    tracker["total"] = 0
    monkeypatch.setattr(certification, "certify_plan", lambda level: {"package": "freemocap", "total": 6})
    assert start_check.start_check_needed()


# - The job, in a real spawn child (module-level stand-ins, so the child can import them) -

def own_pass(level, progress, cancel, *, ui_remote, blender_exe_path=None, **options):
    progress({"package": "freemocap", "kind": level, "state": "done", "step": None, "checks": [], "done": 6, "total": 6,
              "seconds_left": None})
    return {"checks": [{"name": "spawn-child", "result": "pass", "reason": None}], "evidence": {"reasons": []}}


def own_fail(level, progress, cancel, *, ui_remote, blender_exe_path=None, **options):
    return {"checks": [{"name": "data-folder", "result": "fail", "reason": "PermissionError"}], "evidence": {"reasons": []}}


def own_until_cancelled(level, progress, cancel, *, ui_remote, blender_exe_path=None, **options):
    while not cancel.is_set():
        time.sleep(0.05)
    return {"checks": [{"name": "spawn-child", "result": "not-run", "reason": "cancelled"}], "evidence": {"reasons": ["cancelled"]}}


def tracker_quick(level, progress, cancel, **options):
    # no EP named: every GPU EP with no reviewed row, field-test ones included
    assert level == "quick" and set(options) == {"test_media_dir", "abandon"}
    progress({"package": "skellytracker", "kind": level, "state": "running", "step": None, "checks": [], "done": 1,
              "total": 3, "seconds_left": 9})
    return {"checks": [{"name": "cpu:video", "result": "pass", "reason": None}, {"name": "cpu:live", "result": "pass", "reason": None},
                       {"name": "dml@x-0:probe", "result": "pass", "reason": None},
                       {"name": "dml@x-0:video", "result": "fail", "reason": "keypoints-differ"},
                       {"name": "dml@x-0:live", "result": "not-run", "reason": "video-not-passed"},
                       {"name": "dml@x-0", "result": "fail", "reason": "keypoints-differ"}], "evidence": {"reasons": []}}


CAMERA_FAIL = "cam.media-foundation.046d-085c.0:rate"


def camera_quick(level, progress, cancel, **options):
    """skellycam's quick check, which runs first: a stand-in, so that no test opens a camera (ADR-7RFY). Its report has no
    `id`, as skellycam's own reports."""
    assert level == "quick" and set(options) >= {"test_media_dir", "recording_folder", "abandon"}
    progress({"package": "skellycam", "kind": level, "state": "running", "step": {"section": None, "name": "detect"},
              "checks": [{"section": None, "name": "detect", "result": None}], "done": 0, "total": 2, "seconds_left": None})
    return {"schema": "skellycertify.report/1.7.0", "kind": level, "created_utc": "2026-12-04T10:00:00Z", "host": {},
            "package": {"name": "skellycam", "version": "2.0.0-alpha.6", "commit": None, "tree_modified": None},
            "checks": [{"name": "detect", "result": "pass", "reason": None},
                       {"name": CAMERA_FAIL, "result": "fail", "reason": "frames-late"}],
            "cleanup": [], "evidence": {"valid": False, "reasons": ["no-commit", "modified-tree"]}}


def test_the_start_check_passes_the_test_media_folder_to_each_package_and_writes_nothing_there(base, monkeypatch):
    """The quick level downloads and writes nothing there; skellytracker reads its own frames file when the folder does
    not hold it (format 2.8), so it always gets the folder."""
    media = base / "test-media"
    monkeypatch.setenv("FREEMOCAP_TEST_MEDIA_DIR", str(media))
    calls = []

    def camera(level, progress, cancel, **options):
        calls.append(("skellycam", options))
        return {"checks": [{"name": "detect", "result": "pass"}], "evidence": {"reasons": []}}

    def tracker(level, progress, cancel, **options):
        calls.append(("skellytracker", options))
        return {"checks": [{"name": "cpu:video", "result": "pass"}], "evidence": {"reasons": []}}

    def own(level, progress, cancel, **options):
        calls.append(("freemocap", options))
        return own_fail(level, progress, cancel, **options)

    start_check_job(lambda message: None, multiprocessing.Event(), ui_remote=False, own_certify=own,
                    certify=tracker, camera_certify=camera)
    assert calls == [("skellycam", {"cameras": None, "test_media_dir": str(media), "recording_folder": str(base / "certify"),
                                    "wedged_out": set()}),
                     ("freemocap", {"ui_remote": False, "blender_exe_path": None, "test_media_dir": str(media)}),
                     ("skellytracker", {"test_media_dir": str(media)})]
    assert not media.exists(), "the quick level writes nothing in the shared folder"


def _manager(own, needed=True):
    flag = multiprocessing.Value("b", False)
    return QuickCheckManager(global_kill_flag=flag, worker_registry=WorkerRegistry(global_kill_flag=flag, worker_mode=WorkerMode.PROCESS),
                             read_status=lambda: (CertificationHost(), (), None, ()), read_start_needed=lambda: needed,
                             own_certify=own, certify=tracker_quick, camera_certify=camera_quick)


def _run_to_end(manager, cancel_when_running=False):
    packages = []
    manager.refresh()
    manager.start(pair=None, detector_type="rtmpose", seconds_estimate=120, holds=lambda: ())
    deadline = time.monotonic() + 60
    while manager.running and time.monotonic() < deadline:
        if cancel_when_running:
            manager.cancel()
        time.sleep(0.3)
        manager.refresh()
        packages.append(manager.run and manager.run.package)
    assert not manager.running
    return packages


def tracker_until_cancelled(level, progress, cancel, **options):
    while not cancel.is_set():
        progress({"package": "skellytracker", "kind": level, "state": "running", "step": None, "checks": [], "done": 2,
                  "total": 11, "seconds_left": None})
        time.sleep(0.1)
    return {"checks": [{"name": "cpu:video", "result": "not-run", "reason": "cancelled"}], "evidence": {"reasons": ["cancelled"]}}


C922, KIYO, USB = "Logitech C922", "Razer Kiyo Pro", "USB Camera"


def _camera_report(*cameras, other_fail=False):
    """A skellycam quick report with a summary item for each `(name, result, reason)` camera, and a check row with that
    reason: a `fail` row for a failed camera (a `fail` row with an info code also for a passed one), else `not-run`."""
    checks = [{"name": "detect", "result": "pass", "reason": None}]
    for index, (name, result, reason) in enumerate(cameras):
        if reason is not None and result != "skipped":
            failed = result == "fail" or reason == "no-native-jpeg"
            checks.append({"name": f"cam.{index}:rate", "result": "fail" if failed else "not-run", "reason": reason, "module": name})
    if other_fail:
        checks.append({"name": "group:take:finished", "result": "fail", "reason": "take-error"})
    return {"checks": checks, "evidence": {"reasons": []},
            "summary": [{"group": "camera", "name": name, "device": "046d:085c", "result": result,
                         **({"reason": reason} if result == "skipped" else {})} for name, result, reason in cameras]}


def camera_warned(level, progress, cancel, **options):
    """skellycam's report with one passed and one failed camera (module level, for the spawn child)."""
    return _camera_report((C922, "fail", "no-mjpg-mode"), (KIYO, "pass", None))


def test_a_test_with_no_camera_stand_in_reaches_no_camera(base):
    """The autouse guard of conftest.py: in this process and in a job's spawn child, skellycam's real certify is never
    called (ADR-7RFY)."""
    import skellycam
    for call in (skellycam.certify, skellycam.certify_plan):
        with pytest.raises(AssertionError, match="real certify"):
            call("quick")
    manager = _manager(own_pass)
    manager.camera_certify = None
    try:
        _run_to_end(manager)
        assert (manager.start_results[0].package, manager.start_results[0].result, manager.start_results[0].reason) == (
            "skellycam", "error", "AssertionError")
    finally:
        manager.shutdown()


def test_camera_and_pipeline_starts_are_refused_while_the_start_check_is_required_and_the_check_can_start(base):
    import asyncio
    from freemocap.app.freemocap_application import FreemocapApplication
    manager = _manager(own_until_cancelled)
    try:
        manager.refresh()
        assert manager.snapshot(()).start_required
        for kind, words in (("cameras", "cameras"), ("realtime", "processing"), ("posthoc", "processing")):
            with pytest.raises(StartRefused) as refused:
                manager.claim(kind)
            assert refused.value.detail == {"code": "start-check-required", "message":
                                            f"FreeMoCap must finish its system checks before {words} can start."}
        application = SimpleNamespace(quick_checks=manager)  # the application's own admission points use these kinds
        for start in (FreemocapApplication.create_or_update_realtime_pipeline, FreemocapApplication.create_posthoc_mocap_pipeline,
                      FreemocapApplication.create_posthoc_calibration_pipeline):
            with pytest.raises(StartRefused, match="before processing can start"):
                asyncio.run(start.__wrapped__(application, None, None))  # unwrapped: no type check of the stand-ins
        assert manager.claims == []
        manager.start(pair=None, detector_type="rtmpose", seconds_estimate=1, holds=lambda: ())
        assert manager.running, "the start check itself is how the requirement clears"
    finally:
        manager.shutdown()


def test_skellycams_manager_still_gives_the_camera_values_that_refuse_the_check(monkeypatch):
    """`hung_camera_ids` is a plain field of skellycam's manager, not a decided host API field (ADR-D5NG), and
    `wedged_camera_ids()` gives `{camera_id: {"code", "name"}}`: a change there must fail here, with the real class, not
    silently end the refusal of the start check and the full benchmark."""
    import dataclasses
    import multiprocessing
    from unittest.mock import Mock
    from skellycam.core.camera_group.camera_group_manager import CameraGroupManager
    from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry
    from freemocap.certify_values import _wedged_cameras
    assert "hung_camera_ids" in {field.name for field in dataclasses.fields(CameraGroupManager)}
    manager = CameraGroupManager(multiprocessing.Value("b", False), Mock(spec=WorkerRegistry),
                                 closed_failures={"cam-1": ("dead", {"code": "stalled"}),
                                                  "cam-2": ("failed", {"code": "camera-in-use"})})
    manager.detected_cameras["cam-1"] = SimpleNamespace(name="Kiyo Pro")  # a stand-in of the detected camera
    application = SimpleNamespace(camera_group_manager=manager, camera_names={})
    monkeypatch.setattr("freemocap.app.freemocap_application.get_freemocap_app", lambda: application)
    assert _wedged_cameras() == {"cam-1": ("Kiyo Pro", "stalled")}, "a failure that does not block is not a wedge"
    from skellycam.core.camera.capture.failure_codes import CUT_CODES
    from skellycam.certify_app.quick_check_router import CLOSE_FAILED_CODES
    assert set(CLOSE_FAILED_CODES) == set(CUT_CODES), "the shared router's copy of skellycam's close-failed codes"


def _camera_app(wedged=None, names=None):
    """A stand-in of the application with skellycam's manager: its wedged cameras `{camera_id: {"code", "name"}}`."""
    wedged = {} if wedged is None else wedged
    manager = SimpleNamespace(hung_camera_ids=set(), wedged=wedged, wedged_camera_ids=lambda: dict(wedged))
    return SimpleNamespace(camera_group_manager=manager, camera_names={} if names is None else names)


@pytest.mark.parametrize(("wedged", "expected"), [
    *[({"cam-1": {"code": code, "name": "C930e"}}, {"cam-1": ("C930e", code)}) for code in WEDGE_CODES],
    ({"cam-1": {"code": "stalled", "name": ""}}, {"cam-1": ("Kiyo Pro", "stalled")}),  # freemocap's name memory
    ({"cam-2": {"code": "stalled", "name": ""}}, {"cam-2": ("", "stalled")}),  # no name: never the id
    ({"cam-3": {"code": "hung", "name": ""}}, {"cam-3": ("", "hung")}),  # the default name holds the id
    ({7: {"code": "hung", "name": ""}}, {"7": ("", "hung")}),
    ({}, {}),
], ids=[*WEDGE_CODES, "name-memory", "no-name", "default-name", "int-id", "none"])
def test_the_wedged_cameras_come_from_skellycams_wedged_camera_ids(monkeypatch, wedged, expected):
    from freemocap.certify_values import _wedged_cameras
    application = _camera_app(wedged, {"cam-1": "Kiyo Pro", "cam-2": "", "cam-3": "Camera-cam-3"})
    monkeypatch.setattr("freemocap.app.freemocap_application.get_freemocap_app", lambda: application)
    assert _wedged_cameras() == expected
