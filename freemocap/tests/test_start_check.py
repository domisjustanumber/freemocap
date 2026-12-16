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
from fastapi import FastAPI
from fastapi.testclient import TestClient
from skellycam.core.camera.capture.failure_codes import WEDGE_CODES
from skellycam.core.ipc.process_management.managed_worker import WorkerMode
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry

from freemocap.core.streaming.message_model import CertificationHost, PipelineHold
from freemocap import certification
from freemocap.certify_app import report_store, start_check
from freemocap.certify_app.quick_check import StartRefused
from freemocap.system.certify.checks import QuickCheckManager, start_check_job

def _reviewed(monkeypatch, rows: tuple) -> None:
    """The app's reviewed rows "this platform is certified for freemocap" (`CertifyApp.reviewed_rows`)."""
    from dataclasses import replace

    from freemocap.certify_app import app
    monkeypatch.setattr(app, "_app", replace(app.current(), reviewed_rows=rows))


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

ISSUE = "https://github.com/domisjustanumber/skellycertify/issues/7"
PASSED = ({"failed": [], "from_bundle": None}, None)


def _keep(created: str, results: dict, kind: str = "quick") -> str:
    """A report in freemocap's store with these check results, as `certify()` keeps one."""
    import uuid
    report_id = str(uuid.uuid4())
    certification._write_json(certification.reports_dir() / f"{report_id}.json", {
        "schema": certification.SCHEMA, "id": report_id, "kind": kind, "created_utc": created,
        "checks": [{"name": name, "result": result, "reason": None} for name, result in results.items()],
        "evidence": {"valid": False, "reasons": ["no-commit"]}})
    return report_id


def test_own_reports_are_kept_with_the_hand_in_states_and_not_sent_makes_them_pending(base, no_blender, no_sessions,
                                                                                     monkeypatch):
    monkeypatch.setattr(certification, "_spawn_imports", lambda cancelled, facts=None: ({"failed": ["cv2"], "errors": [{"error": "ImportError"}], "from_bundle": None}, None))
    failed = certification.certify("quick")
    [row] = certification.pending_reports()
    assert row == {"report_id": failed["id"], "package": "freemocap", "kind": "quick", "created_utc": failed["created_utc"], "has_failure": True,
                   "evidence_valid": failed["evidence"]["valid"], "state": "pending", "reference": None}
    assert certification.read_report(failed["id"]) == failed
    certification.mark_reports([failed["id"]], "covered", reference=ISSUE)
    assert certification.pending_reports() == []
    [row] = certification.pending_reports(include_handed_in=True)
    assert (row["state"], row["reference"]) == ("covered", ISSUE)
    certification.mark_reports([failed["id"]], "opened")
    assert [(row["state"], row["reference"]) for row in certification.pending_reports(True)] == [("opened", None)]
    certification.mark_reports([failed["id"]], "pending")  # "Not sent", also from opened or covered
    assert [(row["state"], row["reference"]) for row in certification.pending_reports()] == [("pending", None)]
    for ids, state, reference in (([failed["id"]], "sent", None), (["no-such-report"], "covered", None),
                                  ([failed["id"]], "pending", ISSUE), (failed["id"], "opened", None)):
        with pytest.raises(ValueError):
            certification.mark_reports(ids, state, reference=reference)
    assert [row["state"] for row in certification.pending_reports(True)] == ["pending"], "a refused mark changes nothing"
    with pytest.raises(ValueError):
        certification.read_report("../start-check")
    cancel = multiprocessing.Event()
    cancel.set()
    certification.certify("quick", None, cancel)
    assert len(list(certification.reports_dir().glob("*.json"))) == 1, "a run with no pass or fail is not kept"


def test_a_new_quick_pass_prunes_older_passes_not_handed_in(base):
    old = _keep("2026-11-19T10:00:00Z", {"spawn-child": "pass", "data-folder": "pass"})
    smaller = _keep("2026-11-19T10:30:00Z", {"spawn-child": "pass"})
    handed_in = _keep("2026-11-19T11:00:00Z", {"spawn-child": "pass", "data-folder": "pass"})
    failure = _keep("2026-11-19T12:00:00Z", {"spawn-child": "pass", "data-folder": "fail"})
    full = _keep("2026-11-19T09:00:00Z", {"spawn-child": "pass", "data-folder": "pass"}, kind="full")
    other = _keep("2026-11-19T09:30:00Z", {"blender": "pass"})  # a pass that no newer report repeats
    newest = _keep("2026-11-19T13:00:00Z", {"spawn-child": "pass", "data-folder": "pass"})
    certification.mark_reports([handed_in], "opened")
    report_store._prune_reports()
    kept = {path.stem for path in certification.reports_dir().glob("*.json")}
    assert kept == {handed_in, failure, full, other, newest} and not kept & {old, smaller}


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

OTHER = "ubuntu-26.04-arm64"  # a platform that is not this system's
FINISHED = [("skellycam", "pass", None), ("freemocap", "fail", "data-folder"), ("skellytracker", "pass", None)]


def test_a_finished_start_check_on_this_platform_stops_the_start_check_for_each_version(base, monkeypatch):
    """ADR-KW7P: the record of a finished check, pass or fail, counts for its platform; the versions are a fact only.
    ADR-QF5F: the key of skellycam's `platform_key()` equals `host.os.key` of the report writer on this system."""
    assert start_check.start_check_needed()
    start_check.record_finished(FINISHED)
    assert not start_check.start_check_needed()
    record = json.loads((base / "certify" / "start-check.json").read_text(encoding="utf-8"))
    assert record["format"] == 2 and record["platform"] == start_check.platform_key() == certification._host()["os"]["key"]
    assert record["results"] == [list(row) for row in FINISHED] and record["versions"] == start_check.version_set()
    versions = start_check.version_set()
    monkeypatch.setattr(start_check, "version_set", lambda: {**versions, "skellytracker": "9.9.9", "freemocap": "9.9.9"})
    assert not start_check.start_check_needed(), "a new version does not lock"
    monkeypatch.setattr(start_check, "platform_key", lambda: OTHER)
    assert start_check.start_check_needed(), "another platform locks"


def test_the_full_benchmark_needs_a_finished_check_on_this_platform_whose_freemocap_row_passed(base, monkeypatch):
    """Owner, Q79 and ADR-KW7P: a finished check releases the app, but only one whose freemocap row passed, of any
    version, admits the full benchmark; so do a reviewed row and "nothing to check"."""
    start_check.record_finished(FINISHED)
    assert not start_check.start_check_needed() and start_check.start_check_needed(full=True)
    start_check.record_finished([("skellycam", "fail", "x"), ("freemocap", "pass", None), ("skellytracker", "fail", "y")])
    assert not start_check.start_check_needed(full=True)
    versions = start_check.version_set()
    monkeypatch.setattr(start_check, "version_set", lambda: {**versions, "freemocap": "9.9.9"})
    assert not start_check.start_check_needed(full=True), "any version"
    start_check.record_finished([("skellytracker", "fail", "crashed")])  # a crash of the check child (crash_record)
    assert not start_check.start_check_needed() and start_check.start_check_needed(full=True)
    _reviewed(monkeypatch, ({"platform": start_check.platform_key(), "kind": "full"},))
    assert not start_check.start_check_needed(full=True), "a reviewed row still admits the full benchmark"
    _reviewed(monkeypatch, ())
    monkeypatch.setattr(start_check, "_has_checks", lambda: False)
    assert not start_check.start_check_needed(full=True), "so does nothing to check"


def test_a_record_with_malformed_rows_is_read_without_an_error(base):
    """A hand-edited record must not stop the status refresh, which would keep the app "still starting"."""
    start_check.record_path().parent.mkdir(parents=True)
    for results in ([{"freemocap": "pass"}, "freemocap", 7], {"freemocap": "pass"}, None):
        start_check.record_path().write_text(json.dumps({"format": 2, "platform": "x", "results": results}), encoding="utf-8")
        assert start_check.stored_record() == ("x", False)


def test_a_reviewed_row_for_this_platform_stops_the_start_check(base, monkeypatch):
    key = start_check.platform_key()
    _reviewed(monkeypatch, ({"platform": key, "kind": "quick"},))
    assert start_check.start_check_needed(), "only a full report gives a reviewed row"
    _reviewed(monkeypatch, ({"platform": OTHER, "kind": "full"},))
    assert start_check.start_check_needed(), "a row of another platform"
    _reviewed(monkeypatch, ({"platform": key, "kind": "full", "issue": 1, "reviewed": "2026-11-19"},))
    assert not start_check.start_check_needed()
    monkeypatch.setattr(start_check, "platform_key", lambda: None)
    _reviewed(monkeypatch, ({"platform": None, "kind": "full"},))
    assert start_check.start_check_needed(), "a null platform matches no reviewed row"


def test_a_null_platform_is_recorded_as_null_and_does_not_lock_at_each_start(base, monkeypatch):
    """Owner, C23: the writer cannot read a part of the platform (format 3.10)."""
    monkeypatch.setattr(start_check, "platform_key", lambda: None)
    assert start_check.start_check_needed()
    start_check.record_finished(FINISHED)
    assert json.loads(start_check.record_path().read_text(encoding="utf-8"))["platform"] is None
    assert not start_check.start_check_needed()
    monkeypatch.setattr(start_check, "platform_key", lambda: OTHER)
    assert start_check.start_check_needed(), "a known platform is not the null one"


@pytest.mark.parametrize(("os", "key"), [
    ({"os_name": "Windows", "os_release": "11", "os_arch": "amd64", "build_family": "26300"}, "windows-11-x86_64"),
    ({"os_name": "Windows", "os_release": "10", "os_arch": "amd64", "build_family": "22000"}, "windows-11-x86_64"),
    ({"os_name": "Windows", "os_release": "10", "os_arch": "amd64", "build_family": "19045"}, "windows-10-x86_64"),
    ({"os_name": "Windows", "os_release": "11", "os_arch": "arm64", "build_family": "26100"}, "windows-11-arm64"),
    ({"os_name": "Darwin", "os_release": "24.1.0", "os_arch": "arm64", "build_family": "15"}, "macos-15-arm64"),
    ({"os_name": "Linux", "os_release": "6.8.0-45-generic", "os_arch": "x86_64", "build_family": "ubuntu-24.04"},
     "ubuntu-24.04-x86_64"),
    ({"os_name": "Linux", "os_release": "6.8.0", "os_arch": "aarch64", "build_family": "arch-"}, "arch-rolling-arm64"),
    ({"os_name": "Linux", "os_release": "6.8.0", "os_arch": "x86_64", "build_family": "opensuse-tumbleweed-20261201"},
     "opensuse-tumbleweed-20261201-x86_64"),
    ({"os_name": "Linux", "os_release": "6.8.0", "os_arch": "riscv64", "build_family": "debian-13"}, None),
    ({"os_name": "Windows", "os_release": "11", "os_arch": "amd64", "build_family": "None"}, None),
])
@pytest.mark.parametrize("entry", [{"report": {"checks": []}}, {"crashed": "posthoc-session"}], ids=["pass", "marker"])
def test_an_old_record_counts_for_the_same_platform(base, monkeypatch, os, key, entry):
    """ADR-KW7P (owner, C3): a record written before format 2 (`versions`, `os`, and `report` or `crashed`) counts for
    its platform, of any version; only its `report` (a freemocap pass) admits the full benchmark. A Windows feature
    update or a Linux kernel update keeps the platform."""
    old = {"versions": {"freemocap": "0.0.1", "skellycam": None, "skellytracker": "0.0.1"},
           "os": {**os, "freemocap": "0.0"}, **entry}
    start_check.record_path().parent.mkdir(parents=True)
    start_check.record_path().write_text(json.dumps(old), encoding="utf-8")
    assert start_check.stored_record() == (key, "report" in entry)
    monkeypatch.setattr(start_check, "platform_key", lambda: key)
    assert not start_check.start_check_needed()
    assert start_check.start_check_needed(full=True) is ("crashed" in entry)
    monkeypatch.setattr(start_check, "platform_key", lambda: OTHER)
    assert start_check.start_check_needed()


def test_the_start_check_is_not_needed_when_no_packages_quick_plan_has_a_check_to_run(base, monkeypatch):
    import skellytracker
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


def camera_until_cancelled(level, progress, cancel, **options):
    while not cancel.is_set():
        progress({"package": "skellycam", "kind": level, "state": "running", "step": None, "checks": [], "done": 0,
                  "total": 2, "seconds_left": None})
        time.sleep(0.05)
    return {"checks": [{"name": "detect", "result": "not-run", "reason": "cancelled"}], "evidence": {"reasons": ["cancelled"]}}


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


def test_the_start_check_runs_each_package_records_freemocaps_pass_and_releases_the_ui(base):
    manager = _manager(own_pass)
    try:
        manager.refresh()
        assert manager.snapshot(()).start_required
        _run_to_end(manager)
        assert [(row.package, row.result, row.reason) for row in manager.start_results] == [
            ("skellycam", "fail", CAMERA_FAIL), ("freemocap", "pass", None), ("skellytracker", "fail", "dml@x-0:video")]
        assert not manager.snapshot(()).start_required, "a finished check releases the UI, pass or fail"
        assert manager.last_result is None, "the EP quick check's result stays as it was"
        assert json.loads((base / "certify" / "start-check.json").read_text(encoding="utf-8"))["results"] == [
            ["skellycam", "fail", CAMERA_FAIL], ["freemocap", "pass", None], ["skellytracker", "fail", "dml@x-0:video"]], \
            "one record at the end, with each package's row (ADR-KW7P)"
        # skellycam keeps no reports: its report joins freemocap's hand-in list, unchanged, under a new file name
        (row,) = [row for row in certification.pending_reports() if row["package"] == "skellycam"]
        assert row["has_failure"] and certification.read_report(row["report_id"]) == camera_quick("quick", lambda m: None,
            None, test_media_dir=None, recording_folder=None, abandon=None)
    finally:
        manager.shutdown()


def tracker_until_released(level, progress, cancel, **options):
    """skellytracker's part, running until the test writes `release` in the base folder (the spawn child inherits it)."""
    import os
    from pathlib import Path
    release = Path(os.environ["FREEMOCAP_BASE_FOLDER"]) / "release"
    while not release.exists() and not cancel.is_set():
        progress({"package": "skellytracker", "kind": level, "state": "running", "step": None, "checks": [], "done": 2,
                  "total": 11, "seconds_left": None})
        time.sleep(0.1)
    return {"checks": [{"name": "cpu:video", "result": "pass", "reason": None}], "evidence": {"reasons": []}}


def tracker_until_cancelled(level, progress, cancel, **options):
    while not cancel.is_set():
        progress({"package": "skellytracker", "kind": level, "state": "running", "step": None, "checks": [], "done": 2,
                  "total": 11, "seconds_left": None})
        time.sleep(0.1)
    return {"checks": [{"name": "cpu:video", "result": "not-run", "reason": "cancelled"}], "evidence": {"reasons": ["cancelled"]}}


@pytest.mark.parametrize("own", [own_pass, own_fail])
def test_the_lock_and_the_refusal_hold_until_the_last_package_of_the_required_start_check_ends(base, own):
    """The record is written only when the whole run ends (ADR-KW7P), so freemocap's end releases nothing."""
    record = base / "certify" / "start-check.json"
    manager = _manager(own)
    manager.read_start_needed = lambda: not record.exists()  # the store, as `start_check_needed` reads it
    manager.certify = tracker_until_released
    try:
        manager.refresh()
        manager.start(pair=None, detector_type="rtmpose", seconds_estimate=60, holds=lambda: ())
        deadline = time.monotonic() + 60
        while not (manager.run and manager.run.package == "skellytracker"):
            assert time.monotonic() < deadline and manager.running
            time.sleep(0.1)
            manager.refresh()
        manager.status_changed()
        manager.refresh()
        assert manager.running and not record.exists(), "freemocap's part ended, the run did not"
        assert manager.snapshot(()).start_required, "skellytracker's part still runs"
        for kind in ("cameras", "realtime", "posthoc"):
            with pytest.raises(StartRefused) as refused:
                manager.claim(kind)
            assert refused.value.detail["code"] == "start-check-required"
        (base / "release").touch()
        while manager.running:
            assert time.monotonic() < deadline
            time.sleep(0.1)
            manager.refresh()
        assert record.exists() and not manager.snapshot(()).start_required, "the whole start check ended"
        manager.release(manager.claim("cameras"))
    finally:
        manager.shutdown()


def test_a_cancel_in_the_last_package_writes_no_record_and_keeps_the_lock_also_when_freemocaps_part_passed(base):
    """ADR-KW7P (owner, C4): only a run with no `cancelled` row counts."""
    record = base / "certify" / "start-check.json"
    manager = _manager(own_pass)
    manager.read_start_needed = lambda: not record.exists()
    manager.certify = tracker_until_cancelled
    try:
        manager.refresh()
        manager.start(pair=None, detector_type="rtmpose", seconds_estimate=60, holds=lambda: ())
        deadline = time.monotonic() + 60
        while not (manager.run and manager.run.package == "skellytracker"):
            assert time.monotonic() < deadline and manager.running
            time.sleep(0.1)
            manager.refresh()
        manager.cancel()
        assert manager.running and manager.snapshot(()).start_required
        while manager.running:
            assert time.monotonic() < deadline
            time.sleep(0.1)
            manager.refresh()
        assert [(row.package, row.result, row.reason) for row in manager.start_results][1:] == [
            ("freemocap", "pass", None), ("skellytracker", "not-run", "cancelled")]
        assert manager.snapshot(()).start_required and not record.exists()
    finally:
        manager.shutdown()


def test_a_failed_freemocap_check_releases_the_ui_and_skips_the_start_check_on_this_platform(base):
    manager = _manager(own_fail)
    try:
        _run_to_end(manager)
        assert (manager.start_results[1].package, manager.start_results[1].result, manager.start_results[1].reason) == (
            "freemocap", "fail", "data-folder")
        assert not manager.snapshot(()).start_required
        # a finished check, not a pass: not asked again at the next launch, but no gate of the full benchmark
        record = json.loads((base / "certify" / "start-check.json").read_text(encoding="utf-8"))
        assert record["results"][1] == ["freemocap", "fail", "data-folder"]
        assert not start_check.start_check_needed() and start_check.start_check_needed(full=True)
    finally:
        manager.shutdown()


def _tracker_pass(level, progress, cancel, **options):
    return {"checks": [{"name": "cpu:video", "result": "pass"}], "evidence": {"reasons": []}}


def _camera_pass(level, progress, cancel, **options):
    return {"checks": [{"name": "detect", "result": "pass"}]}


def _own_raises(level, progress, cancel, **options):
    raise PermissionError("C:/private")


def _own_no_check(level, progress, cancel, **options):
    return {"checks": [], "evidence": {"reasons": []}}


@pytest.mark.parametrize(("own", "row"), [(_own_raises, ("freemocap", "error", "PermissionError")),
                                          (_own_no_check, ("freemocap", "not-run", "no-check"))])
def test_a_run_whose_freemocap_part_raises_or_has_no_check_is_a_finished_run(base, own, row):
    """ADR-KW7P: any result counts when no row is `cancelled`; this closes the owner question Q80."""
    rows = (("skellycam", "pass", None), row, ("skellytracker", "pass", None))
    assert start_check_job(lambda message: None, multiprocessing.Event(), ui_remote=False, own_certify=own,
                           certify=_tracker_pass, camera_certify=_camera_pass)[:2] == ("start", rows)
    assert json.loads(start_check.record_path().read_text(encoding="utf-8"))["results"] == [list(row) for row in rows]
    assert not start_check.start_check_needed() and start_check.start_check_needed(full=True)


def test_a_run_with_a_cancelled_row_writes_no_record(base):
    cancel = multiprocessing.Event()
    cancel.set()
    assert start_check_job(lambda message: None, cancel, ui_remote=False, own_certify=own_pass,
                           certify=_tracker_pass, camera_certify=_camera_pass)[:2] == ("start", (
        ("skellycam", "pass", None), ("freemocap", "not-run", "cancelled"), ("skellytracker", "not-run", "cancelled")))
    assert not start_check.record_path().exists() and start_check.start_check_needed()


@pytest.mark.parametrize(("camera", "own", "first"), [(camera_quick, own_until_cancelled, ("skellycam", "fail", CAMERA_FAIL)),
                                                      (camera_until_cancelled, own_pass, ("skellycam", "not-run", "cancelled"))])
def test_a_cancelled_start_check_keeps_the_ui_grey_and_skips_the_later_packages(base, camera, own, first):
    """A cancel in skellycam's part (it runs first) skips freemocap's and skellytracker's parts; the lock stays."""
    manager = _manager(own)
    manager.camera_certify = camera
    try:
        _run_to_end(manager, cancel_when_running=True)
        assert [(row.package, row.result, row.reason) for row in manager.start_results] == [
            first, ("freemocap", "not-run", "cancelled"), ("skellytracker", "not-run", "cancelled")]
        assert manager.snapshot(()).start_required
        assert not (base / "certify" / "start-check.json").exists()
    finally:
        manager.shutdown()


def test_skellycam_that_raises_is_an_error_row_and_the_other_packages_still_run(base):
    def camera_raises(level, progress, cancel, **options):
        raise OSError("C:/private")

    def tracker(level, progress, cancel, **options):
        return {"checks": [{"name": "cpu:video", "result": "pass"}], "evidence": {"reasons": []}}
    assert start_check_job(lambda message: None, multiprocessing.Event(), ui_remote=False, own_certify=own_pass,
                           certify=tracker, camera_certify=camera_raises)[:2] == ("start", (
        ("skellycam", "error", "OSError"), ("freemocap", "pass", None), ("skellytracker", "pass", None)))
    assert json.loads(start_check.record_path().read_text(encoding="utf-8"))["results"][0] == ["skellycam", "error", "OSError"]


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


@pytest.mark.parametrize(("cameras", "other_fail", "expected"), [
    ([(C922, "fail", "no-mjpg-mode"), (KIYO, "pass", None)], False, ("warning", ((C922, "no-mjpg-mode"),))),
    ([(C922, "partial", "camera-in-use"), (KIYO, "pass", None)], False, ("warning", ((C922, "camera-in-use"),))),  # Q313
    ([(C922, "fail", "no-mjpg-mode"), (KIYO, "fail", "rate-low")], False,  # Q312, Q318: no camera passed
     ("fail", ((C922, "no-mjpg-mode"), (KIYO, "rate-low")))),
    ([(C922, "fail", "no-mjpg-mode"), (KIYO, "skipped", "busy")], False,  # a busy camera did not pass
     ("fail", ((C922, "no-mjpg-mode"), (KIYO, "camera-in-use")))),
    ([(C922, "fail", "no-mjpg-mode"), (KIYO, "skipped", "reviewed")], False, ("warning", ((C922, "no-mjpg-mode"),))),
    ([(C922, "partial", "prior-check-failed"), (KIYO, "skipped", "busy")], False,  # Q316: no failed check
     ("warning", ((C922, "prior-check-failed"), (KIYO, "camera-in-use")))),
    ([(C922, "partial", "no-native-jpeg"), (KIYO, "pass", None)], False, ("pass", ())),  # Q314: a note for the team only
    ([(C922, "partial", "no-native-jpeg"), (KIYO, "fail", "rate-low")], False,  # the noted camera counts as passed
     ("warning", ((KIYO, "rate-low"),))),
    ([(C922, "fail", "no-mjpg-mode"), (KIYO, "pass", None)], True, ()),  # a failed check of no camera keeps the result
    ([(KIYO, "pass", None)], False, ()),
    ([], False, ()),  # no camera: as before
])
def test_the_dialog_shows_each_camera_that_is_not_usable_as_a_warning_or_a_fail(cameras, other_fail, expected):
    """A failed, partial or busy camera is a warning when another camera passed or no camera has a failed check, and a
    fail when no camera passed; a camera with only codes that are notes for the team passed; a failed check of no
    camera keeps the result (owner, Q312 to Q316, Q318; ADR-3BJ7)."""
    from freemocap.core.streaming.message_model import StartCheckCamera
    shown = start_check.camera_presentation(_camera_report(*cameras, other_fail=other_fail))
    assert shown == ((expected[0], tuple(StartCheckCamera(*camera) for camera in expected[1])) if expected else ())


def test_the_codes_that_are_notes_for_the_team_are_the_same_in_the_ui():
    """The report pop-up reads the same codes (`CAMERA_INFO_CODES` of `report-markdown.ts`; owner, Q314)."""
    from pathlib import Path
    text = (Path(__file__).parents[2] / "freemocap-ui/src/certify-app/report-markdown.ts").read_text(encoding="utf-8")
    listed = re.search(r"CAMERA_INFO_CODES: ReadonlySet<string> = new Set\(\[([^\]]*)\]", text).group(1)
    assert set(re.findall(r"'([a-z-]+)'", listed)) == start_check.INFO_CODES


def camera_warned(level, progress, cancel, **options):
    """skellycam's report with one passed and one failed camera (module level, for the spawn child)."""
    return _camera_report((C922, "fail", "no-mjpg-mode"), (KIYO, "pass", None))


def test_the_skellycam_row_carries_how_the_dialog_shows_its_cameras_and_keeps_its_result(base):
    from freemocap.core.streaming.message_model import StartCheckCamera
    cameras = (StartCheckCamera(C922, "no-mjpg-mode"),)
    assert start_check_job(lambda message: None, multiprocessing.Event(), ui_remote=False, own_certify=own_pass,
                           certify=tracker_quick, camera_certify=camera_warned)[1][0] == (
        "skellycam", "fail", "cam.0:rate", (), "warning", cameras)
    manager = _manager(own_pass)
    manager.camera_certify = camera_warned
    try:
        _run_to_end(manager)
        assert (manager.start_results[0].camera_outcome, manager.start_results[0].cameras) == ("warning", cameras)
        assert manager.start_results[0].result == "fail", "the report's result stays; only the dialog shows a warning"
        assert not manager.snapshot(()).start_required
    finally:
        manager.shutdown()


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


def test_keep_report_keeps_a_report_with_a_pass_or_fail_unchanged_and_no_other(base):
    report = camera_quick("quick", lambda message: None, None, test_media_dir=None, recording_folder=None, abandon=None)
    certification.keep_report(report)
    certification.keep_report({**report, "checks": [{"name": "detect", "result": "not-run", "reason": "cancelled"}]})
    (path,) = certification.reports_dir().glob("*.json")
    assert certification.REPORT_ID.match(path.stem) and json.loads(path.read_text(encoding="utf-8")) == report
    assert "id" not in report, "the report is not changed"
    own = {**report, "id": "a-report-id", "package": {"name": "freemocap"}}
    certification.keep_report(own)
    assert certification.read_report("a-report-id") == own


def test_every_start_is_refused_while_the_start_check_runs_and_it_is_refused_while_work_runs(base):
    manager = _manager(own_until_cancelled)
    try:
        with pytest.raises(StartRefused) as refused:
            manager.start(pair=None, detector_type="rtmpose", seconds_estimate=1,
                          holds=lambda: (PipelineHold("cameras", "g1"),))
        assert refused.value.detail["code"] == "pipelines-running"
        manager.start(pair=None, detector_type="rtmpose", seconds_estimate=1, holds=lambda: ())
        with pytest.raises(StartRefused) as refused:
            manager.claim("recording")
        assert refused.value.detail["code"] == "quick-check-running"
        assert refused.value.detail["message"].startswith("The start check is running")
        assert refused.value.detail["run"]["execution_provider"] is None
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


def test_gated_starts_are_refused_until_the_first_status_read_and_the_check_can_start(base):
    manager = _manager(own_until_cancelled, needed=False)
    try:
        for kind in ("cameras", "realtime", "posthoc"):
            with pytest.raises(StartRefused) as refused:
                manager.claim(kind)
            assert refused.value.detail == {"code": "start-check-required",
                                            "message": "FreeMoCap is still starting; try again in a moment."}
        manager.release(manager.claim("recording"))  # only the gated kinds wait for the first read
        manager.refresh()
        manager.release(manager.claim("cameras"))  # this machine needs no start check
    finally:
        manager.shutdown()
    unread = _manager(own_until_cancelled)
    try:
        unread.start(pair=None, detector_type="rtmpose", seconds_estimate=1, holds=lambda: ())
        assert unread.running, "the start check stays startable before the first read"
    finally:
        unread.shutdown()


def test_camera_and_pipeline_starts_are_admitted_once_the_start_check_is_not_required(base):
    for manager in (_manager(own_pass, needed=False), _manager(own_pass)):
        manager.refresh()
        manager.start_released = manager.start_released or manager.start_required  # a start check ended other than by a cancel
        assert not manager.snapshot(()).start_required
        for kind in ("cameras", "realtime", "posthoc"):
            manager.release(manager.claim(kind))


def test_the_camera_connect_route_is_refused_while_the_start_check_is_required_and_detect_stays_open(base, monkeypatch):
    from fastapi import APIRouter
    from freemocap.certify_app.quick_check_router import camera_starts_admitted
    manager = _manager(own_pass)
    manager.refresh()
    monkeypatch.setattr("freemocap.app.freemocap_application.get_freemocap_app", lambda: SimpleNamespace(quick_checks=manager))
    cameras = APIRouter(prefix="/camera")  # stand-ins at skellycam's paths, gated as app.py gates skellycam's router
    for path in ("/group/apply", "/detect"):
        cameras.add_api_route(path, lambda: "ran", methods=["POST"])
    app = FastAPI()
    app.include_router(cameras, prefix="/skellycam", dependencies=[camera_starts_admitted])
    client = TestClient(app)
    refused = client.post("/skellycam/camera/group/apply")
    assert refused.status_code == 409 and refused.json()["detail"]["message"] == (
        "FreeMoCap must finish its system checks before cameras can start.")
    assert client.post("/skellycam/camera/detect").json() == "ran"
    manager.start_released = True
    assert client.post("/skellycam/camera/group/apply").json() == "ran"
    assert manager.claims == []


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
    from freemocap.certify_app.quick_check_router import CLOSE_FAILED_CODES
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


def test_a_camera_detect_is_refused_only_while_a_check_that_opens_the_cameras_runs(base, monkeypatch):
    from fastapi import APIRouter
    from freemocap.certify_app.quick_check_router import camera_starts_admitted
    from freemocap.core.streaming.message_model import CertificationPair, CertificationRun
    manager = _manager(own_pass, needed=False)
    manager.refresh()
    monkeypatch.setattr("freemocap.app.freemocap_application.get_freemocap_app", lambda: SimpleNamespace(quick_checks=manager))
    cameras = APIRouter(prefix="/camera")  # a stand-in at skellycam's path, gated as app.py gates skellycam's router
    cameras.add_api_route("/detect", lambda: "ran", methods=["POST"])
    app = FastAPI()
    app.include_router(cameras, prefix="/skellycam", dependencies=[camera_starts_admitted])
    client = TestClient(app)
    for run in (CertificationRun(), CertificationRun(level="full")):  # the start check, the full benchmark
        manager.run = run
        refused = client.post("/skellycam/camera/detect")
        assert refused.status_code == 409 and refused.json()["detail"]["code"] == "quick-check-running"
    manager.run = CertificationRun(items=(CertificationPair("dml", "x-0"),))  # a pair check opens no camera
    assert client.post("/skellycam/camera/detect").json() == "ran"
    manager.run = None  # the check ended: the refusal answered one request and left no gate
    assert client.post("/skellycam/camera/detect").json() == "ran"
    assert manager.claims == []


# - Routes -

def test_the_start_check_routes_give_each_packages_plan_and_start_or_refuse(monkeypatch):
    import skellycam
    import skellytracker
    from freemocap.certify_app import quick_check_router as module
    monkeypatch.setattr(skellycam, "certify_plan", lambda level, cameras=None: {  # a stand-in: the real plan lists the cameras
        "package": "skellycam", "kind": level, "seconds_estimate": 30, "total": 4, "risks": [], "downloads": [],
        "system_changes": [], "questions": [], "details": {"checks": ["detect", CAMERA_FAIL]}})
    monkeypatch.setattr(skellytracker, "certify_plan", lambda level: {
        "package": "skellytracker", "kind": level, "seconds_estimate": 90, "total": 6, "downloads": [], "system_changes": [],
        "questions": [], "details": {"execution_providers": ["dml"], "checks": ["dml@x-0"], "not_run": {}}})
    started = []

    def start(**kwargs):
        if kwargs["holds"]():
            raise StartRefused(409, {"code": "pipelines-running", "message": "busy", "gpu_held_by": []})
        started.append(kwargs)
        from freemocap.core.streaming.message_model import CertificationRun
        return CertificationRun(seconds_estimate=kwargs["seconds_estimate"])

    application = _camera_app()
    application.holds, application.quick_checks = (), SimpleNamespace(start=start)
    application.pipeline_holds = lambda: application.holds
    monkeypatch.setattr("freemocap.app.freemocap_application.get_freemocap_app", lambda: application)
    app = FastAPI()
    app.include_router(module.quick_check_router)
    client = TestClient(app)
    plan = client.get("/certify/start_check/plan").json()
    assert [(row["package"], row["checks"], row["total"], row["risks"]) for row in plan["packages"]] == [
        ("skellycam", ["detect", CAMERA_FAIL], 4, []), ("freemocap", list(certification.QUICK_CHECKS), 9, []),
        ("skellytracker", ["dml@x-0"], 6, [])]  # the plan's total, not its count of pairs
    application.holds = (PipelineHold("realtime", "rt1"),)
    assert client.post("/certify/start_check").status_code == 409
    application.holds = ()
    application.camera_group_manager.hung_camera_ids.add(2)
    hung = client.post("/certify/start_check")
    assert (hung.status_code, hung.json()["detail"]) == (409, {"code": "camera-not-responding", "camera_ids": ["2"],
        "message": "The quick check cannot start: a camera stopped responding (2). Replug it. If the quick check is still "
        "refused, start FreeMoCap again."})
    assert application.camera_group_manager.hung_camera_ids == {2}, "read only: skellycam owns the set"
    application.camera_group_manager.hung_camera_ids.clear()
    failures = application.camera_group_manager.wedged
    failures["cam-1"] = {"code": "stalled", "name": ""}  # a camera stalled, then the person pressed Close
    application.camera_names["cam-1"] = "Kiyo Pro"
    wedged = client.post("/certify/start_check")
    assert (wedged.status_code, wedged.json()["detail"]) == (409, {"code": "camera-wedged", "camera_ids": ["cam-1"],
        "message": "The quick check cannot start: camera Kiyo Pro (stalled) stopped sending images. Replug it, turn it on "
        "again, then start the quick check again."})
    assert failures == {"cam-1": {"code": "stalled", "name": ""}}, "read only: skellycam owns the failures"
    application.camera_names.clear()  # a camera that no open group showed: no name, and never its id
    assert client.post("/certify/start_check").json()["detail"]["message"] == (
        "The quick check cannot start: a camera (stalled) stopped sending images. Replug it, turn it on again, then start "
        "the quick check again.")
    del failures["cam-1"]
    failures["cam-3"] = {"code": "hung", "name": ""}
    failures["cam-2"] = {"code": "stalled", "name": "Kiyo Pro"}  # a failed camera of the open group "g"
    application.holds = (PipelineHold("cameras", "g"),)
    both = client.post("/certify/start_check").json()["detail"]
    assert (both["code"], both["camera_ids"], both["message"]) == ("camera-wedged", ["cam-2", "cam-3"],
        "The quick check cannot start: camera Kiyo Pro (stalled) and a camera (hung) stopped sending images. Replug "
        "them, turn them on again, then start the quick check again."), "the open group's camera is named, not only pipelines-running"
    failures["cam-4"] = {"code": "not-killed", "name": "C930e"}  # its process could not be killed: only a restart helps
    cut = client.post("/certify/start_check").json()["detail"]
    assert (cut["code"], cut["camera_ids"], cut["message"]) == ("camera-wedged", ["cam-2", "cam-3", "cam-4"],
        "The quick check cannot start: camera C930e (not-killed) could not be closed. Restart the computer, then start "
        "the quick check again."), "a restart frees each camera, so the answer names only the one that needs it"
    del failures["cam-4"]
    assert started == []
    failures.clear()  # a replug and a new apply clear skellycam's failures
    application.holds = ()
    accepted = client.post("/certify/start_check")
    assert accepted.status_code == 202 and accepted.json()["items"] == []
    assert accepted.json()["seconds_estimate"] == 30 + certification.QUICK_TARGET_SECONDS + 90  # the plans' estimates
    assert started[0]["pair"] is None and started[0]["ui_remote"] is True  # the test client's host is not loopback
    assert client.post("/certify/start_check", json={"blenderExePath": "C:/Blender/blender.exe"}).status_code == 202
    assert started[0]["blender_exe_path"] is None and started[1]["blender_exe_path"] == "C:/Blender/blender.exe"
