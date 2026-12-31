"""The store list: its address, the download, and the script that writes its entries. No test uses the network."""
import importlib.util
import io
import json
import os
import zipfile
from pathlib import Path

import pytest

from freemocap.core.plugins import plugin_store
from freemocap.core.plugins.plugin_store import read_store, refresh_store, store_file

ROOT = Path(__file__).parents[2]
EXAMPLE = ROOT / "packages/freemocap-plugin-kit/examples/example-plugin"
ADDRESS = "https://example.org/example-0.1.0.zip"


def entry(name="example", **more) -> dict:
    texts = {key: "x" for key in plugin_store.ENTRY_TEXTS}
    return texts | {"name": name, "systems": [], "files": {}} | more


def listed(*names, updated="2999-01-01") -> bytes:
    return json.dumps(
        {"updated": updated, "plugins": [entry(name) for name in names]}
    ).encode()


@pytest.fixture
def web(monkeypatch, tmp_path):
    """What the address gives, and each address that was asked."""
    monkeypatch.setattr(plugin_store, "tracking_downloads_folder", lambda: tmp_path)
    monkeypatch.setattr("skellytracker.core.detectors.sources.online", lambda: True)
    web = {"body": listed("example"), "asked": []}

    def get(address):
        web["asked"].append(address)
        if isinstance(web["body"], Exception):
            raise web["body"]
        return web["body"]

    monkeypatch.setattr(plugin_store, "_get", get)
    return web


def test_the_list_comes_from_the_address_of_the_config_one_time_each_day(web):
    assert refresh_store() is None and list(read_store()) == ["example"]
    assert web["asked"] == [plugin_store.store_address()]
    assert web["asked"][0].startswith("https://")
    refresh_store()
    assert len(web["asked"]) == 1
    refresh_store(force=True)
    assert len(web["asked"]) == 2
    os.utime(store_file(), (0, 0))
    refresh_store()
    assert len(web["asked"]) == 3


def test_no_network_after_the_user_stopped_the_online_checks(web, monkeypatch):
    monkeypatch.setattr("skellytracker.core.detectors.sources.online", lambda: False)
    assert refresh_store(force=True) is None and web["asked"] == []


@pytest.mark.parametrize(
    "body",
    [b"<html>a home page</html>", b"[]", b'{"plugins": []}', OSError("offline")],
)
def test_a_wrong_answer_keeps_the_last_list_and_names_the_host(web, body):
    refresh_store()
    web["body"] = body
    assert "skelly.cam" in refresh_store(force=True)
    assert list(read_store()) == ["example"]


def test_the_list_of_a_newer_release_wins_but_not_over_a_list_with_no_time(
    web, monkeypatch, tmp_path
):
    release = tmp_path / "release.json"
    release.write_bytes(listed("release", updated="2027-02-01"))
    monkeypatch.setattr(plugin_store, "RELEASE_LIST", release)
    assert list(read_store()) == ["release"]
    store_file().write_bytes(listed("old", updated="2027-01-01"))
    assert list(read_store()) == ["release"]
    store_file().write_bytes(listed("new", updated="2027-03-01"))
    assert list(read_store()) == ["new"]
    store_file().write_text(json.dumps({"plugins": [entry("mine")]}))
    assert list(read_store()) == ["mine"]


def test_the_release_list_is_valid_and_each_download_uses_https():
    data = json.loads(plugin_store.RELEASE_LIST.read_text(encoding="utf-8"))
    assert plugin_store._is_list(json.dumps(data).encode())
    assert all(plugin["archive"].startswith("https://") for plugin in data["plugins"])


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
    web["body"] = store.read_bytes()
    assert refresh_store() is None
    assert read_store()["example"] == second and set(read_store()) == {
        "example",
        "other",
    }
    assert set(second["files"]) == {
        "pyproject.toml",
        "uv.lock",
        "example_plugin/__main__.py",
    }
