"""The lists of plugins: their sources, the download, and the script that writes its entries. No test uses the network."""
import importlib.util
import io
import json
import os
import zipfile
from pathlib import Path

import pytest

from freemocap.core.plugins import plugin_sources, plugin_store
from freemocap.core.plugins.plugin_sources import (
    PluginError,
    add_plugin_source,
    list_plugin_sources,
    skipped_plugin_sources,
    user_sources_file,
)
from freemocap.core.plugins.plugin_store import read_list, refresh_lists

ROOT = Path(__file__).parents[2]
EXAMPLE = ROOT / "packages/freemocap-plugin-kit/examples/example-plugin"
ADDRESS = "https://example.org/example-0.1.0.zip"
PROD, EXPERIMENTAL = list_plugin_sources()[:2]


def entry(name="example", **more) -> dict:
    texts = {key: "x" for key in plugin_store.ENTRY_TEXTS}
    texts["archive"] = ADDRESS
    return texts | {"name": name, "systems": [], "files": {}} | more


def listed(*names, updated="2999-01-01", **more) -> bytes:
    entries = [entry(name, **more) for name in names]
    return json.dumps({"updated": updated, "plugins": entries}).encode()


@pytest.fixture
def web(monkeypatch, tmp_path):
    """What each address gives, and each address that was asked."""
    monkeypatch.setattr(plugin_sources, "tracking_downloads_folder", lambda: tmp_path)
    monkeypatch.setattr("skellytracker.core.detectors.sources.online", lambda: True)
    web = {
        PROD.address: listed("example"),
        EXPERIMENTAL.address: listed("new"),
        "asked": [],
    }

    def get(address):
        web["asked"].append(address)
        if isinstance(web[address], Exception):
            raise web[address]
        return web[address]

    monkeypatch.setattr(plugin_store, "_get", get)
    return web


def test_the_project_has_a_published_and_an_experimental_source():
    assert [
        (source.name, source.experimental, source.official)
        for source in (PROD, EXPERIMENTAL)
    ] == [("prod", False, True), ("experimental", True, True)]
    assert set(plugin_store.RELEASE_LISTS) == {"prod", "experimental"}


def test_each_list_comes_from_its_address_one_time_each_day(web):
    assert refresh_lists() is None
    assert (list(read_list(PROD)), list(read_list(EXPERIMENTAL))) == (
        ["example"],
        ["new"],
    )
    assert web["asked"] == [PROD.address, EXPERIMENTAL.address]
    assert all(address.startswith("https://") for address in web["asked"])
    refresh_lists()
    assert len(web["asked"]) == 2
    refresh_lists(force=True)
    assert len(web["asked"]) == 4
    os.utime(PROD.list_file, (0, 0))
    refresh_lists()
    assert web["asked"][4:] == [PROD.address]


def test_no_network_after_the_user_stopped_the_online_checks_but_a_folder_is_read(
    web, monkeypatch, tmp_path
):
    monkeypatch.setattr("skellytracker.core.detectors.sources.online", lambda: False)
    (tmp_path / "plugins.json").write_bytes(listed("mine"))
    add_plugin_source(str(tmp_path))
    assert refresh_lists(force=True) is None and web["asked"] == []
    assert list(read_list(list_plugin_sources()[2])) == ["mine"]


@pytest.mark.parametrize(
    "body",
    [b"<html>a home page</html>", b"[]", b'{"plugins": []}', OSError("offline")],
)
def test_a_wrong_answer_keeps_the_last_list_and_does_not_stop_the_others(web, body):
    refresh_lists()
    web[PROD.address], web[EXPERIMENTAL.address] = body, listed("newer")
    problem = refresh_lists(force=True)
    assert problem.count("skelly.cam") == 1
    assert list(read_list(PROD)) == ["example"]
    assert list(read_list(EXPERIMENTAL)) == ["newer"]


def test_the_list_of_a_newer_release_wins(web, monkeypatch, tmp_path):
    release = tmp_path / "release.json"
    release.write_bytes(listed("release", updated="2027-02-01"))
    monkeypatch.setattr(plugin_store, "RELEASE_LISTS", {"prod": release})
    assert list(read_list(PROD)) == ["release"]
    PROD.list_file.parent.mkdir()
    PROD.list_file.write_bytes(listed("old", updated="2027-01-01"))
    assert list(read_list(PROD)) == ["release"]
    PROD.list_file.write_bytes(listed("new", updated="2027-03-01"))
    assert list(read_list(PROD)) == ["new"]


@pytest.mark.parametrize(
    "archive", [r"\\other\share\a.zip", "C:/a.zip", "/a.zip", "../a.zip", "a.zip"]
)
def test_a_list_from_the_web_cannot_name_a_file_and_a_folder_only_its_own(
    web, tmp_path, archive
):
    web[PROD.address] = listed("example", archive=archive)
    refresh_lists()
    assert read_list(PROD) == {}
    (tmp_path / "plugins.json").write_bytes(listed("example", archive=archive))
    add_plugin_source(str(tmp_path))
    refresh_lists()
    assert bool(read_list(list_plugin_sources()[2])) == (archive == "a.zip")


def test_a_source_of_the_user_needs_https_or_a_folder(web, tmp_path):
    for address in ("", "http://example.org/a.json", "a/b", str(tmp_path / "absent")):
        with pytest.raises(PluginError, match="is not a list of plugins"):
            add_plugin_source(address)
    with pytest.raises(PluginError, match="in the list already"):
        add_plugin_source(PROD.address)
    add_plugin_source(" https://example.org/a.json ")
    add_plugin_source("https://example.org/a-json")
    assert [source.name for source in list_plugin_sources()[2:]] == [
        "example-org-a-json",
        "example-org-a-json-2",
    ]


def test_a_broken_file_of_the_user_does_not_stop_the_sources_of_the_project(web):
    address = "https://example.org/a.json"
    user_sources_file().write_text(
        json.dumps({"sources": {"prod": {"address": address}, "x": {"no": 1}}})
    )
    assert list_plugin_sources() == [PROD, EXPERIMENTAL]
    assert skipped_plugin_sources() == ["prod"]
    user_sources_file().write_text("{")
    assert list_plugin_sources() == [PROD, EXPERIMENTAL]
    with pytest.raises(PluginError, match="cannot read"):  # and does not lose the file
        add_plugin_source(address)


def test_the_release_lists_are_valid_and_each_download_uses_https():
    for file in plugin_store.RELEASE_LISTS.values():
        data = json.loads(file.read_text(encoding="utf-8"))
        assert plugin_store._is_list(json.dumps(data).encode())
        assert all(
            plugin["archive"].startswith("https://") for plugin in data["plugins"]
        )


def example_zip(extra: str = "") -> bytes:
    file = io.BytesIO()
    with zipfile.ZipFile(file, "w") as opened:
        for name in ("pyproject.toml", "uv.lock", "example_plugin/__main__.py"):
            opened.writestr(name, (EXAMPLE / name).read_text(encoding="utf-8") + extra)
    return file.getvalue()


def test_the_script_writes_an_entry_that_freemocap_reads(web, tmp_path):
    spec = importlib.util.spec_from_file_location(
        "add_plugin_to_store", ROOT / "tools/add_plugin_to_store.py"
    )
    script = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(script)
    store = tmp_path / "list.json"
    store.write_bytes(listed("other", updated="2026-01-01"))
    with pytest.raises(SystemExit, match="author, download_bytes, installed_bytes"):
        script.add(ADDRESS, example_zip(), store)
    sizes = {"author": "FreeMoCap", "download_bytes": 3, "installed_bytes": 4}
    first = script.add(ADDRESS, example_zip(), store, **sizes)
    second = script.add(ADDRESS, example_zip("\n"), store)  # a new release
    assert second["sha256"] != first["sha256"] and second["author"] == "FreeMoCap"
    web[PROD.address] = store.read_bytes()
    assert refresh_lists() is None
    assert read_list(PROD)["example"] == second and set(read_list(PROD)) == {
        "example",
        "other",
    }
    assert set(second["files"]) == {
        "pyproject.toml",
        "uv.lock",
        "example_plugin/__main__.py",
    }
