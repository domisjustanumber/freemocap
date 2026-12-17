"""freemocap's part of the certify report file: its reason texts, its own modules in a built file, its host block and
its build identity (report format 1.13.0-alpha.3). The tests of the shared writer `skellycam/certify_app/report_file.py`
are in SkellyCam (`skellycam/tests/certify/test_certify_app_report_file.py`).

`fixtures/certify/valid-quick.md` is a copy of skellycertify `relay/samples/` at `9e6d575` (format 1.4.0). When the
skellycertify checkout and node are present, the relay's own validator (`relay/src/report.js`, `relay/src/privacy.js`)
checks the built file.
"""

import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path
from types import SimpleNamespace

import pytest

from skellycam.certify_app import report_file
from freemocap.system.certify import build_identity
from skellycam.certify_app.report_file import build_report_file

FIXTURES = Path(__file__).parent / "fixtures" / "certify"
RULE_SHA = hashlib.sha256((Path(__file__).resolve().parents[2] / "certify-tree-rule.toml").read_bytes()).hexdigest()
RELAY_SRC = Path(__file__).resolve().parents[3] / "skellycertify" / "relay" / "src"


@pytest.fixture(autouse=True)
def _no_sibling_texts(monkeypatch):
    """Part 8 reads the texts of skellytracker and skellycam from their installed lists; these tests fix them as none,
    so a sibling that adds texts does not change the expected tables. freemocap's own texts stay."""
    real = report_file.package_texts.__wrapped__
    monkeypatch.setattr(report_file, "package_texts", lambda name: real(name) if name == "freemocap" else {})


def _sample(name: str) -> tuple[str, dict]:
    text = (FIXTURES / name).read_text(encoding="utf-8").replace("\r\n", "\n")
    return text, json.loads(text.split("```json\n")[1].rsplit("```", 1)[0])


def _relay_verdict(body: bytes) -> dict:
    """The relay's parse and privacy verdict on `body`, from its own JavaScript."""
    script = (f"import {{parseReport}} from '{(RELAY_SRC / 'report.js').as_uri()}';"
              f"import {{privacyRule}} from '{(RELAY_SRC / 'privacy.js').as_uri()}';"
              "let t='';process.stdin.setEncoding('utf8');process.stdin.on('data',c=>t+=c);process.stdin.on('end',()=>{"
              "try{const r=parseReport(t);console.log(JSON.stringify({rule:privacyRule(r.markdown,r.data)}));}"
              "catch(e){console.log(JSON.stringify({refused:e.code,detail:e.detail}));}});")
    result = subprocess.run(["node", "--input-type=module", "-e", script], input=body, capture_output=True, timeout=60,
                            check=True)
    return json.loads(result.stdout)


def _head(body: bytes) -> str:
    return body.decode("utf-8").split("\n## Data\n")[0]


def test_each_reason_code_of_freemocap_has_a_text_that_part_8_can_show():
    """Format 1.12.0, 5.4: freemocap's list (the docstring of `freemocap/certification.py`) gives each of its codes a
    text in `REASON_TEXTS`: at most 200 characters, the characters of rule 18 and rule 17. An exception class name has
    `EXCEPTION_TEXT` (owner, Q325), which obeys the same rules; another package's exception class name has no text."""
    from freemocap import certification
    listed = re.findall(r"(?m)^- `([a-z][a-z-]*)`:", certification.__doc__.split("freemocap's reason codes")[1])
    assert sorted(listed) == sorted(certification.REASON_TEXTS)
    assert all(report_file.text_ok(text) for text in [*certification.REASON_TEXTS.values(), certification.EXCEPTION_TEXT])
    assert report_file.reason_text("freemocap", "PermissionError") == certification.EXCEPTION_TEXT
    assert report_file.reason_text("skellytracker", "DownloadError") == report_file.NO_TEXT
    assert not report_file.text_ok("x" * 201) and not report_file.text_ok("a <b>") and not report_file.text_ok("a\nb")


def test_freemocaps_own_modules_obey_the_privacy_rules_and_the_relay_validator_beside_skellytrackers(tmp_path, monkeypatch):
    """freemocap's real `certify()` with stand-ins for the spawn child and Blender, quick and full, in one file with two
    skellytracker modules (one file may hold modules of two packages)."""
    from freemocap import certification

    monkeypatch.setenv("FREEMOCAP_BASE_FOLDER", str(tmp_path))
    monkeypatch.setattr(certification, "_spawn_imports", lambda cancelled, facts=None: ({"failed": [], "from_bundle": None}, None))
    monkeypatch.setattr(certification, "_posthoc", lambda cancelled, cleanup, media, test_media_dir: (
        "pass", None, {"frames": 3, "execution_providers": {"person": "cpu", "wholebody": "cpu"}, "seconds": 8.5}))
    monkeypatch.setattr(certification, "_realtime", lambda cancelled, media, test_media_dir: ("pass", None, {
        "frames": 4, "tracked_frames": 3, "execution_providers": {"person": "cpu", "wholebody": "cpu"}, "seconds": 8.6}))
    monkeypatch.setattr(certification, "_blender", lambda cancelled, path=None: (
        "record-only", None, {"found": True, "version_major": 5, "version_minor": 2, "version_patch": 3}))
    # the level full with stand-ins for its recording, its pairs, its post-hoc session and Blender: nothing downloads
    monkeypatch.setattr(certification, "_pairs", lambda: [("cpu", "cpu", None, "CPU")])
    monkeypatch.setattr(certification, "_recording", lambda cancelled, folder, media: ("pass", None, {"downloaded": False}, tmp_path, None))
    monkeypatch.setattr(certification, "_usable_labels", lambda: {"cpu"})
    monkeypatch.setattr(certification, "_benchmark", lambda *args: ("pass", None, {"frames": 300, "stages": {
        "graph.load_and_track": {"total_s": 24.6, "ms_per_frame": 82.0, "fps": 12.2}}}))
    monkeypatch.setattr(certification, "_blender_path", lambda path: None)
    monkeypatch.setattr(build_identity, "source_read", lambda: ("a" * 40, False, "c" * 64, "git"))
    monkeypatch.setattr(build_identity, "dependencies", lambda names: [
        {"name": name, "version": "1.0.0", "commit": "b" * 40, "tree_modified": False, "tree_check": "git"} for name in names])
    quick, full = certification.certify("quick", ui_remote=False, setups=[]), certification.certify("full")
    assert quick["details"] == full["details"] == {"tree_read": "git"}
    # format 1.11.0, 3.2: the Blender add-on runs in Blender only for the export of the level full
    assert [item["name"] for item in quick["package"]["dependencies"]] == list(build_identity.SIBLINGS)
    assert [item["name"] for item in full["package"]["dependencies"]] == list(build_identity.FULL_SIBLINGS)
    assert quick["package"]["tree_check"] == "git" and quick["package"]["tree_rule"] == "c" * 64
    # format 1.8.0, 2.6: freemocap has no setup check, so each plan has an empty `setups` list whatever the option
    assert certification.certify_plan("quick", setups=["lamp"])["setups"] == []
    # format 1.13.0, 3.7: the `platform` item first; at `full` only `data-folder` of its checks runs
    assert full["summary"] == [{"group": "platform", "name": "FreeMoCap", "device": None, "result": "pass"},
                               {"group": "component", "name": "Data folder", "device": None, "result": "pass"},
                               {"group": "component", "name": "Sample recording", "device": None, "result": "pass"},
                               {"group": "component", "name": "Blender", "device": None, "result": "skipped",
                                "reason": "not-installed"},
                               {"group": "benchmark", "name": "CPU", "device": None, "stage": "tracking",
                                "ms_per_frame": 82.0, "fps": 12.2}]
    _, data = _sample("valid-quick.md")
    # build_report_file applies freemocap's Python copy of privacy rules 1 to 11 and raises on a break
    _, body = build_report_file([quick, full, *data["modules"]], "freemocap and skellytracker", build_identity.app_block())
    built = json.loads(body.decode("utf-8").split("```json\n")[1].rsplit("```", 1)[0])
    assert built["schema"] == report_file.SCHEMA and built["modules"][:2] == [quick, full]
    assert quick["schema"] == full["schema"] == certification.SCHEMA == "skellycertify.report/1.13.0-alpha.3"
    # format 1.10.0, 3.1: the length of each whole run, a number of 0 or more, directly after `created_utc`
    assert all(isinstance(report["seconds"], float) and report["seconds"] >= 0 for report in (quick, full))
    assert list(quick)[list(quick).index("created_utc") + 1] == "seconds"
    head = _head(body)
    assert "| - | CPU | tracking | 82.0 | 12.2 |\n\n| Module | Result |\n|---|---|\n| FreeMoCap | pass |\n| Build identity |" in head
    assert "| Blender | record |" in head and "| Blender | skipped (not installed) |" in head  # quick: found; full: not
    assert head.count("| Data folder | pass |") == 2
    if RELAY_SRC.is_dir() and shutil.which("node") is not None:
        assert _relay_verdict(body) == {"rule": 0}


def test_freemocaps_host_gives_each_memory_value_rounded_down_to_a_whole_mib(monkeypatch):
    """Format 1.10.0, 3.3: `memory_bytes`, `vram_bytes` and `shared_memory_bytes` are multiples of 1,048,576."""
    from types import SimpleNamespace

    from freemocap import certification

    gpu = SimpleNamespace(vendor="nvidia", name="NVIDIA GeForce RTX 3070", pci_vendor_id=0x10de, pci_device_id=0x2484,
                          driver_version="610.88", driver_stack="nvidia", vram_total_bytes=8589934592 + 1048575,
                          shared_memory_bytes=None)
    host = SimpleNamespace(os_name="Windows", os_release="11", os_version="10.0.26300", os_build=26300,
                           os_label="Windows 11 Home 26H2", arch="AMD64", native_arch="AMD64", cpu_name="AMD Ryzen 7 7700X",
                           memory_total_bytes=68388003840, gpus=[gpu, SimpleNamespace(**{**vars(gpu), "shared_memory_bytes": 17000000000})])
    monkeypatch.setattr("skellytracker.core.system.host.probe_host", lambda: host)
    found = certification._host()
    assert found["memory_bytes"] == 68387078144  # the example of the spec: 65219 MiB
    assert [(item["vram_bytes"], item["shared_memory_bytes"]) for item in found["gpus"]] == [
        (8589934592, None), (8589934592, 16999514112)]  # 16212 MiB
    # format 1.13.0, 3.3: the OS key and the driver stack that skellytracker's probe gives
    assert (found["os"]["key"], found["os"]["distro"], found["gpus"][0]["driver_stack"]) == ("windows-11-x86_64", None, "nvidia")


@pytest.mark.parametrize(("os_name", "build", "arch", "release", "expected"), [
    ("Windows", 22000, "x86_64", None, ("windows-11-x86_64", None)),
    ("Windows", "19045", "x86_64", None, ("windows-10-x86_64", None)),
    ("Windows", None, "x86_64", None, (None, None)),
    ("Darwin", "15.2", "arm64", None, ("macos-15-arm64", None)),
    ("Linux", "6.8.0", "x86_64", {"ID": "ubuntu", "VERSION_ID": "24.04"}, ("ubuntu-24.04-x86_64", "ubuntu")),
    ("Linux", "6.8.0", "arm64", {"ID": "Arch"}, ("arch-rolling-arm64", "arch")),
    ("Linux", "6.8.0", "x86_64", {"ID": "opensuse-tumbleweed", "VERSION_ID": "2026-12-01"},
     ("opensuse-tumbleweed-2026_12_01-x86_64", "opensuse-tumbleweed")),
    ("Linux", "6.8.0", "riscv64", {"ID": "debian", "VERSION_ID": "13"}, (None, "debian")),
    ("Linux", "6.8.0", "x86_64", OSError, (None, None)),
])
def test_the_os_key_follows_the_rule_of_the_format(monkeypatch, os_name, build, arch, release, expected):
    """Format 1.13.0, 3.10: `<id>-<version>-<arch>`; Windows 11 from build 22000; the macOS major version; the Linux `ID`
    and `VERSION_ID` (`-` as `_`, `rolling` with none); `null` for another architecture or a part that is not known."""
    from types import SimpleNamespace

    from freemocap import certification

    def os_release():
        if release is OSError:
            raise OSError("no os-release")
        return release
    monkeypatch.setattr(certification.platform, "freedesktop_os_release", os_release)
    assert certification._os_key(SimpleNamespace(os_name=os_name, os_build=build), arch) == expected


def _checkout(tmp_path, monkeypatch) -> Path:
    """A git repository with one commit that holds `freemocap/__init__.py` and this repository's rule file, as a source
    checkout."""
    from types import SimpleNamespace

    package = tmp_path / "freemocap"
    package.mkdir()
    (package / "__init__.py").write_text("x = 1\n", encoding="utf-8")
    shutil.copyfile(Path(__file__).parents[2] / "certify-tree-rule.toml", tmp_path / "certify-tree-rule.toml")
    for args in (("init", "-q"), ("add", "."),
                 ("-c", "user.name=test", "-c", "user.email=test@example.com", "commit", "-q", "-m", "one")):
        subprocess.run(["git", *args], cwd=tmp_path, check=True, capture_output=True)
    monkeypatch.setattr(build_identity, "freemocap", SimpleNamespace(__file__=str(package / "__init__.py"), __version__="2.0.0"))
    return package


@pytest.mark.skipif(shutil.which("git") is None, reason="needs git")
def test_a_checkout_gives_its_commit_and_its_tree_state_by_the_shared_rule(tmp_path, monkeypatch):
    """ADR-NAN5: a clean checkout gives its HEAD, `False`, the sha256 of the rule file and `git`; an untracked file in the code
    counts, as a change to a tracked file does."""
    package = _checkout(tmp_path, monkeypatch)
    head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=tmp_path, check=True, capture_output=True, text=True).stdout.strip()
    assert build_identity.source_read.__wrapped__() == (head, False, RULE_SHA, "git")
    (package / "new.py").write_text("y = 2\n", encoding="utf-8")
    assert build_identity.source_read.__wrapped__() == (head, True, RULE_SHA, "git")
    (package / "new.py").unlink()
    (package / "__init__.py").write_text("x = 2\n", encoding="utf-8")
    assert build_identity.source_read.__wrapped__() == (head, True, RULE_SHA, "git")
    build_identity.source_read.cache_clear()
    try:
        assert build_identity.source_identity() == (head, True)
    finally:
        build_identity.source_read.cache_clear()


def test_no_checkout_a_frozen_app_and_a_ci_build_never_call_git(tmp_path, monkeypatch):
    """ADR-NAN5: with no `.git` beside the package, or in a frozen app, there are no values and `build-file`; a CI build
    gives the values that CI wrote in `build_info.py`, no rule and `build-file`. None of the three calls git."""
    package = tmp_path / "freemocap"
    package.mkdir()
    monkeypatch.setattr(build_identity, "freemocap", type("M", (), {"__file__": str(package / "__init__.py")}))
    monkeypatch.setattr(build_identity.source_tree, "read", lambda root: pytest.fail("git was called"))
    assert build_identity.source_read.__wrapped__() == (None, None, None, "build-file")
    (tmp_path / ".git").mkdir()
    monkeypatch.setattr(build_identity.sys, "frozen", True, raising=False)
    assert build_identity.source_read.__wrapped__() == (None, None, None, "build-file")
    monkeypatch.setattr(build_identity, "BUILD_GIT_SHA", "a" * 40)
    monkeypatch.setattr(build_identity, "BUILD_TREE_MODIFIED", False)
    assert build_identity.source_read.__wrapped__() == ("a" * 40, False, None, "build-file")


CLEAN = {"name": "skellycam", "version": "1.0.0", "commit": "b" * 40, "tree_modified": False, "tree_check": "git"}


@pytest.mark.parametrize("read, check, dependency, reasons", [
    (("a" * 40, False, "c" * 64, "git"), "git", CLEAN, []),
    (("a" * 40, True, "c" * 64, "git"), "git", CLEAN, ["modified-tree"]),
    (("a" * 40, True, None, "git"), "git", CLEAN, ["modified-tree"]),
    (("a" * 40, None, None, "no-rule"), "none", CLEAN, ["modified-tree"]),
    ((None, None, None, "not-top"), "none", CLEAN, ["no-commit", "modified-tree"]),
    (("a" * 40, False, None, "build-file"), "build-file", CLEAN, ["tree-not-checked"]),
    (("a" * 40, False, "c" * 64, "git"), "git", {**CLEAN, "tree_modified": True}, ["dependency-modified"]),
    (("a" * 40, False, "c" * 64, "git"), "git", {**CLEAN, "tree_modified": None, "tree_check": "none"},
     ["dependency-modified"]),
    (("a" * 40, False, "c" * 64, "git"), "git", {**CLEAN, "tree_check": "build-file"}, ["dependency-modified"])])
def test_the_build_identity_reasons_and_details_follow_the_source_read(monkeypatch, read, check, dependency, reasons):
    """ADR-NAN5 and report format 1.11.0 (3.2, 7.1 statement 3): `package.commit`, `tree_modified` and `tree_rule` come
    from `source_read()`, and `details` gives `tree_read`. Only `tree_check` `git`, `record` or `manifest` proves a
    `false`: a value that only the build wrote gives `tree-not-checked`. A sibling in `dependencies` that is not
    `false` with such a check gives `dependency-modified`."""
    from freemocap import certification

    monkeypatch.setattr(build_identity, "source_read", lambda: read)
    monkeypatch.setattr(build_identity, "dependencies", lambda names: [dependency])
    monkeypatch.setattr(certification.freemocap, "__version__", "2.0.0")
    package, found, details = certification._identity()
    assert (package["commit"], package["tree_modified"], package["tree_rule"], found) == (*read[:3], reasons)
    assert (package["tree_check"], package["dependencies"], details) == (check, [dependency], {"tree_read": read[3]})


def test_a_sibling_is_read_by_git_only_when_it_is_an_editable_checkout(tmp_path, monkeypatch):
    """An editable sibling gets `source_tree.read` of the root of its `direct_url.json`; another install or a frozen
    app gets no commit and `tree_check` `none`."""
    direct = {"url": tmp_path.as_uri(), "dir_info": {"editable": True}}
    distribution = SimpleNamespace(version="1.2.3", read_text=lambda name: json.dumps(direct))
    monkeypatch.setattr(build_identity.importlib.metadata, "distribution", lambda name: distribution)
    seen = []
    monkeypatch.setattr(build_identity.source_tree, "read", lambda root: seen.append(root) or ("b" * 40, False, None, "git"))
    assert build_identity._dependency("skellycam") == {"name": "skellycam", "version": "1.2.3", "commit": "b" * 40,
                                                    "tree_modified": False, "tree_check": "git"}
    assert seen == [tmp_path]
    none = {"name": "skellycam", "version": "1.2.3", "commit": None, "tree_modified": None, "tree_check": "none"}
    monkeypatch.setattr(build_identity.sys, "frozen", True, raising=False)
    assert build_identity._dependency("skellycam") == none
    monkeypatch.delattr(build_identity.sys, "frozen")
    direct["dir_info"] = {}
    assert build_identity._dependency("skellycam") == none and seen == [tmp_path]


@pytest.mark.parametrize("version, expected", [("2.0.0a6", "2.0.0-a.6"), ("1.2.3rc1", "1.2.3-rc.1"),
                                               ("1.2.3.dev4", "1.2.3-dev.4"), ("2024.9.1019", "2024.9.1019"),
                                               ("0.1.0", "0.1.0"), ("1.2", "1.2")])
def test_a_dependency_version_is_in_the_semver_form(version, expected):
    """`package.dependencies[].version` has the meaning of `package.version`, which is SemVer (format 3.2)."""
    assert build_identity._semver(version) == expected
