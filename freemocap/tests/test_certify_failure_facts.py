"""The parts of report format 1.13.0 that freemocap writes (skellyspecs certify-reports, format 1.13.0-alpha.3).

The tests check these rules:

- A caught error gives the failure facts `error` (its class name, never its message) and `errno` when it has one (Windows
  gives `hresult` in its place, and only for an error of the system).
- `host.os.key` is `<id>-<version>-<arch>` (3.10), or null when a part cannot be read.
- The `platform` item (3.7) is `fail` when a check of `PLATFORM_CHECKS` failed, else `partial` when one did not run,
  else `pass`. It is absent when none of them ran.
- A check has `facts` only when it fails or has a reason (ADR-9BCA), each key of its `facts` is in the `failure_facts` of its entry in
  `specs/certify-checks.yaml`, and no fact is in `numbers` (5.8 rule 9). A `stage` is a word of the `stages` of its entry.
- Each reason code is lower case (5.2). The template file `certify-templates.toml` has one entry for each code of
  `REASON_TEXTS`, each with the same text, and `over-frame-period` has only the result `record-only`, and the report file reads the texts of a package from its template file.
- The report file has the line `- Recording disk:` and the component rows of the platform, codec and usb-controller
  items (4.2 parts 3 and 6).
- A check that does not pass keeps its log window, scrubbed, in `<data folder>/certify/logs/<report id>/freemocap/`;
  a check that passes and a run that is abandoned keep none.
"""

from __future__ import annotations

import logging
import sys
import tomllib
from pathlib import Path

import pytest
import skellylogs
import yaml

from freemocap import certification
from skellycam.certify_app import report_file

_real_blender = certification._blender  # before the `quick` fixture replaces it

ROOT = Path(__file__).resolve().parents[2]
needs_log_window = pytest.mark.skipif(not hasattr(skellylogs, "LogWindow"),
                                      reason="needs a skellylogs with LogWindow; without it a run writes no log window")
HOME = "/" + "/".join(("home", "someone"))  # a made-up home folder, built so the private-data check passes


def _errno(number: int) -> dict:
    """The number fact of an `OSError` that Python made: Windows gives none, as it has no `winerror`."""
    return {} if sys.platform == "win32" else {"errno": number}


def _entries() -> dict[str, dict]:
    data = yaml.safe_load((ROOT / "specs" / "certify-checks.yaml").read_text(encoding="utf-8"))
    return {entry["name"]: entry for entry in data["checks"]}


def _entry(name: str) -> dict:
    entries = _entries()
    return entries.get(name) or entries["posthoc:<label>"]


@pytest.fixture
def quick(tmp_path, monkeypatch):
    """`certify("quick")` in a data folder of `tmp_path` with no real child process, Blender or preview."""
    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path))
    monkeypatch.setattr(certification, "_spawn_imports", lambda cancelled, facts=None: ({"failed": [], "from_bundle": None}, None))
    monkeypatch.setattr(certification, "_blender", lambda cancelled, path=None: ("not-run", "not-installed", {"found": False}))
    monkeypatch.setattr(certification, "_preview_payload", lambda media, test_media_dir: ("record-only", None, None))
    monkeypatch.setattr(certification, "_posthoc", lambda cancelled, cleanup, media, test_media_dir: ("pass", None, None, None))
    monkeypatch.setattr(certification, "_realtime", lambda cancelled, media, test_media_dir: ("pass", None, None, None))
    return tmp_path


def test_an_error_gives_its_class_name_and_errno_and_never_its_message():
    assert certification.error_facts(FileNotFoundError(2, HOME + "/secret")) == {"error": "FileNotFoundError", **_errno(2)}
    assert certification.error_facts(ImportError("no module at " + HOME)) == {"error": "ImportError"}
    class _Hidden(Exception):
        pass

    assert certification.CLASS_NAME.match(certification.error_facts(_Hidden("x"))["error"])  # skellytracker's `error_code()`
    assert certification._raised(PermissionError(13, "x"), stage="write") == (
        "fail", "raised", None, {"error": "PermissionError", **_errno(13), "stage": "write"})
    assert certification.cleanup_row("posthoc-session:work-folder", OSError("x")) == {
        "name": "posthoc-session:work-folder", "result": "fail", "reason": "raised", "facts": {"error": "OSError"}}


@pytest.mark.parametrize("name, build, arch, release, key", [
    ("Windows", "26100", "x86_64", None, "windows-11-x86_64"),
    ("Windows", "19045", "x86_64", None, "windows-10-x86_64"),
    ("Windows", "22000", "arm64", None, "windows-11-arm64"),
    ("Darwin", "15.3.1", "arm64", None, "macos-15-arm64"),
    ("Linux", None, "x86_64", {"ID": "ubuntu", "VERSION_ID": "24.04"}, "ubuntu-24.04-x86_64"),
    ("Linux", None, "arm64", {"ID": "Fedora", "VERSION_ID": "41-beta"}, "fedora-41_beta-arm64"),
    ("Linux", None, "x86_64", {"ID": "arch"}, "arch-rolling-x86_64"),
    ("Linux", None, "x86_64", {}, None),
    ("Windows", None, "x86_64", None, None),
    ("Darwin", "15.3", "riscv64", None, None),
])
def test_the_os_key_has_the_form_of_3_10(monkeypatch, name, build, arch, release, key):
    from types import SimpleNamespace
    monkeypatch.setattr(certification.platform, "freedesktop_os_release", lambda: release or {})
    assert certification._os_key(SimpleNamespace(os_name=name, os_build=build), arch)[0] == key


def test_the_host_has_the_os_key_and_no_recording_disk():
    host = certification._host()
    key = host["os"]["key"]
    assert key is None or certification.OS_KEY.match(key)
    assert "recording_disk" not in host  # skellycam writes it (owner, Q2)


@pytest.mark.parametrize("os_name, build, machine, native, key, arch", [
    ("Darwin", "15.3", "x86_64", "arm64", "macos-15-arm64", "x86_64"),  # Python under Rosetta
    ("Windows", "26100", "AMD64", "ARM64", "windows-11-arm64", "x86_64"),  # x64 Python on Windows on Arm
    ("Windows", "26100", "AMD64", None, "windows-11-x86_64", "x86_64"),  # no native reading: Python's machine
])
def test_the_os_key_takes_the_real_cpu_architecture(monkeypatch, os_name, build, machine, native, key, arch):
    from types import SimpleNamespace

    from skellytracker.core.system import host as tracker_host
    probed = SimpleNamespace(os_name=os_name, os_release="x", os_version="x", os_build=build, os_label=None,
                             arch=machine, native_arch=native, cpu_name=None, memory_total_bytes=None, gpus=())
    monkeypatch.setattr(tracker_host, "probe_host", lambda: probed)
    host = certification._host()
    assert (host["os"]["key"], host["os"]["arch"]) == (key, arch)  # `os.arch` stays the architecture of Python


@pytest.mark.parametrize("results, expected", [
    ({"spawn-child": "pass", "data-folder": "pass"}, "pass"),
    ({"spawn-child": "pass", "posthoc-session": "not-run", "realtime-session": "pass"}, "partial"),
    ({"spawn-child": "pass", "posthoc-session": "not-run", "realtime-session": "fail"}, "fail"),
    ({"spawn-child": "not-run", "bundle-imports": "not-run"}, None),
    ({"preview-payload": "record-only", "blender": "not-run"}, None),
])
def test_the_platform_item_judges_only_its_checks(results, expected):
    items = certification._platform_items([{"name": name, "result": result} for name, result in results.items()])
    assert items == ([] if expected is None else
                     [{"group": "platform", "name": "FreeMoCap", "device": None, "result": expected}])


def _check_facts(report: dict) -> None:
    for row in [*report["checks"], *report["cleanup"]]:
        if row.get("result") != "fail" and row.get("reason") is None:
            assert "facts" not in row, row  # a fact needs a `fail` or a reason (ADR-9BCA)
            continue
        entry = _entry(row["name"].split(":")[0] if row["name"].startswith("posthoc-session:") else row["name"])
        assert set(row.get("facts", {})) <= set(entry["failure_facts"]), row
        assert not set(row.get("numbers") or {}) & {"error", "errno", "exit_code", "stage"}, row
        if "stage" in row.get("facts", {}):
            assert row["facts"]["stage"] in entry["stages"], row


def test_failed_checks_write_their_facts_only_in_facts(quick, monkeypatch):
    monkeypatch.setattr(certification, "_spawn_imports", lambda cancelled, facts=None: (
        {"failed": ["cv2"], "errors": [{"error": "ImportError"}], "from_bundle": None}, None))
    monkeypatch.setattr(certification, "_data_folder", lambda: certification._raised(PermissionError(13, "x"), stage="write"))
    monkeypatch.setattr(certification, "_posthoc", lambda cancelled, cleanup, media, test_media_dir: (
        "fail", "crashed", None, {"exit_code": -11}))
    monkeypatch.setattr(certification, "_realtime", lambda cancelled, media, test_media_dir: (
        "fail", "raised", None, {"error": "RuntimeError"}))
    report = certification.certify("quick")
    rows = {row["name"]: row for row in report["checks"]}
    assert rows["bundle-imports"]["facts"] == {"error": "ImportError", "stage": "cv2"}
    assert rows["data-folder"]["facts"] == {"error": "PermissionError", **_errno(13), "stage": "write"}
    assert rows["posthoc-session"]["facts"] == {"exit_code": -11}
    assert rows["realtime-session"]["facts"] == {"error": "RuntimeError"}
    _check_facts(report)
    assert report["summary"][0] == {"group": "platform", "name": "FreeMoCap", "device": None, "result": "fail"}


def test_a_record_only_check_that_raised_writes_its_facts_in_facts(quick, monkeypatch):
    """Format 1.13.0-alpha.3, 5.8 rule 9 (skellyspecs ADR-9BCA): a `record-only` check with a reason can have facts."""
    from freemocap.core.blender import runtime

    def broken(*args, **kwargs):
        raise TimeoutError("took " + HOME)

    monkeypatch.setattr(certification, "_preview_payload", lambda media, test_media_dir: (
        "record-only", "raised", None, certification.error_facts(PermissionError(13, "x"))))
    monkeypatch.setattr(runtime, "executable", lambda path=None: "blender")
    monkeypatch.setattr(runtime, "run_external", broken)
    monkeypatch.setattr(certification, "_blender", _real_blender)  # the real check, on a Blender that times out
    rows = {row["name"]: row for row in certification.certify("quick")["checks"]}
    preview = rows["preview-payload"]
    assert (preview["result"], preview["reason"], preview["facts"]) == (
        "record-only", "raised", {"error": "PermissionError", **_errno(13)})
    assert "numbers" not in preview
    assert rows["blender"]["reason"] == "raised" and rows["blender"]["facts"] == {"error": "TimeoutError"}
    assert rows["blender"]["numbers"] == {"found": True}


def test_a_passing_run_has_no_facts_and_a_platform_pass(quick):
    report = certification.certify("quick")
    _check_facts(report)
    assert not any("facts" in row for row in report["checks"])
    assert report["summary"][0]["group"] == "platform" and report["summary"][0]["result"] == "pass"


def test_the_stages_of_the_list_are_the_stages_of_the_code():
    entries = _entries()
    assert entries["bundle-imports"]["stages"] == list(certification.BUNDLE_MODULES)
    assert entries["data-folder"]["stages"] == list(certification.DATA_FOLDER_STAGES)
    assert entries["recording"]["stages"] == list(certification.RECORDING_STAGES)
    for entry in entries.values():
        assert "exit_code" in entry["failure_facts"], entry  # the crash record can give any check its exit code
        assert ("stage" in entry["failure_facts"]) == ("stages" in entry), entry


def test_the_template_file_has_each_code_with_its_text():
    data = tomllib.loads((ROOT / "certify-templates.toml").read_text(encoding="utf-8"))
    assert data["package"] == "freemocap"
    expected = dict(certification.REASON_TEXTS)
    assert all(certification.REASON_CODE.match(code) for code in expected)
    assert data["format"] == "skellycertify.templates/1.0.0-alpha.2"
    assert data["codes"]["over-frame-period"]["results"] == ["record-only"]
    assert "raised" not in data["codes"]  # a common code: skellyspecs common-templates.toml has it
    assert {code: entry["text"] for code, entry in data["codes"].items()} == expected
    assert set(data["checks"]) == set(_entries())
    assert report_file.template_texts(ROOT / "certify-templates.toml", "freemocap") == expected


def test_the_report_file_reads_a_package_template_file(tmp_path):
    path = tmp_path / "certify-templates.toml"
    path.write_text('format = "skellycertify.templates/1.0.0-alpha.1"\npackage = "skellycam"\n'
                    '[codes.open-failed]\nmeaning = "m"\nresults = ["fail"]\ntext = "The camera did not open."\n'
                    '[codes.inner]\nmeaning = "m"\nresults = ["notice"]\nteam_note = "For the team."\n'
                    '[codes.bad-text]\nmeaning = "m"\nresults = ["fail"]\ntext = "See https://example.org."\n',
                    encoding="utf-8")
    assert report_file.template_texts(path, "skellycam") == {"open-failed": "The camera did not open.", "inner": None}
    assert report_file.template_texts(path, "skellytracker") is None  # another package's file
    assert report_file.template_texts(tmp_path / "absent.toml", "skellycam") is None


def _module(host: dict, summary: list[dict]) -> dict:
    return {"schema": certification.SCHEMA, "package": {"name": "freemocap", "version": "2.0.0"}, "kind": "quick",
            "created_utc": "2026-12-14T10:00:00Z", "host": host, "checks": [], "summary": summary,
            "evidence": {"valid": True, "reasons": []}}


def test_the_markdown_has_the_recording_disk_and_the_new_component_rows():
    gpu = {"id": "10de:2484", "name": "NVIDIA GeForce RTX 3070", "vram_bytes": 8 * 2**30}
    camera_host = {"os": {"label": "Windows 11 Home 26H2"}, "gpus": [gpu],
                   "recording_disk": {"kind": "nvme", "write_mib_s": 1450}}
    summary = [{"group": "platform", "name": "FreeMoCap", "device": None, "result": "pass"},
               {"group": "codec", "name": "nvJPEG decode", "device": "10de:2484", "result": "pass"},
               {"group": "codec", "name": "libjpeg-turbo", "device": None, "result": "pass"},
               {"group": "usb-controller", "name": "USB controller", "device": "AppleT8103USBXHCI", "result": "partial"}]
    lines = report_file._markdown([_module({"os": {"label": "x"}}, []), _module(camera_host, summary)], None, None,
                                  "2026-12-14T10:00:00Z")
    assert "- Recording disk: NVMe, 1450 MiB/s" in lines
    table = lines[lines.index("| Module | Result |"):]
    assert table[2:6] == ["| FreeMoCap | pass |", "| nvJPEG decode on NVIDIA RTX 3070 8 GB | pass |",
                          "| libjpeg-turbo | pass |", "| USB controller AppleT8103USBXHCI | partial |"]
    assert report_file._disk({"kind": "usb", "write_mib_s": None}) == "USB disk"
    no_disk = report_file._markdown([_module({"os": {"label": "x"}, "recording_disk": None}, [])], None, None,
                                    "2026-12-14T10:00:00Z")
    assert not any(line.startswith("- Recording disk:") for line in no_disk)


def _warn_in_realtime(message: str):
    def realtime(cancelled, media, test_media_dir):
        logging.getLogger("freemocap.test").warning(message)
        return "fail", "raised", None, {"error": "RuntimeError"}
    return realtime


@needs_log_window
def test_a_check_that_does_not_pass_keeps_its_scrubbed_log_window(quick, monkeypatch):
    home = str(Path.home())
    monkeypatch.setattr(certification, "_realtime", _warn_in_realtime(f"no frames in {home}/recordings/take-1"))
    report = certification.certify("quick")
    logs = quick / "certify" / "logs" / report["id"] / "freemocap"
    assert sorted(path.name for path in logs.iterdir()) == ["realtime-session.log"]
    text = (logs / "realtime-session.log").read_text(encoding="utf-8")
    assert "no frames in <home>/recordings/take-1" in text and home not in text


@needs_log_window
def test_an_abandoned_run_keeps_no_log_window(quick, monkeypatch):
    import threading
    abandon = threading.Event()

    def realtime(cancelled, media, test_media_dir):
        logging.getLogger("freemocap.test").warning("a warning")
        abandon.set()
        return "not-run", "cancelled", None, None
    monkeypatch.setattr(certification, "_realtime", realtime)
    certification.certify("quick", abandon=abandon)
    assert not (quick / "certify" / "logs").exists()


@needs_log_window
def test_the_log_windows_of_the_5_newest_reports_stay(quick, monkeypatch):
    monkeypatch.setattr(certification, "_realtime", _warn_in_realtime("a warning"))
    ids = [certification.certify("quick")["id"] for _ in range(7)]
    kept = {path.name for path in (quick / "certify" / "logs").iterdir()}
    assert len(kept) == 5 and ids[-1] in kept


@needs_log_window
def test_a_child_gives_its_window_back_and_the_parent_takes_it():
    from skellylogs import LogWindow, Scrubber
    sent = []

    class Queue:
        def put(self, value):
            sent.append(value)
    child = LogWindow(Scrubber(home=HOME))
    child.extend([f"WARNING x: {HOME}/a"])
    certification._WindowQueue(Queue(), child).put({"result": "pass", "reason": None})
    assert sent == [{"result": "pass", "reason": None, "log_lines": ["WARNING x: <home>/a"]}]
    parent = LogWindow(Scrubber())
    token = certification._window.set(parent)
    try:
        assert certification._take_lines(dict(sent[0])) == {"result": "pass", "reason": None}
    finally:
        certification._window.reset(token)
    assert parent.lines() == ["WARNING x: <home>/a"]
