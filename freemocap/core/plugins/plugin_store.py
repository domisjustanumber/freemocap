"""The lists of plugins: one for each source of `plugin_sources.py`.

`plugin_store.json` and `plugin_store_experimental.json` beside this module are the lists of the project. The address of each source
leads to its file on GitHub, and each release holds the copies of its own day for a computer that is offline.
`tools/add_plugin_to_store.py` writes their entries.
"""
import json
import logging
import os
import time
import urllib.parse
from pathlib import Path, PureWindowsPath
from typing import Any

from freemocap_plugin_kit.description import NAME

from freemocap.core.plugins.plugin_sources import PluginSource, list_plugin_sources

logger = logging.getLogger(__name__)

RELEASE_LISTS = {
    "prod": Path(__file__).with_name("plugin_store.json"),
    "experimental": Path(__file__).with_name("plugin_store_experimental.json"),
}
FOLDER_LIST = "plugins.json"
"""The name of the list in a source that is a folder."""
REFRESH_AFTER_SECONDS = 24 * 60 * 60
MAX_LIST_BYTES = 4 << 20
ENTRY_TEXTS = (
    "name",
    "title",
    "type",
    "summary",
    "version",
    "interface",
    "archive",
    "sha256",
)


def read_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as error:
        logger.warning("Could not read %s: %s", path.name, error)
        return {}
    return data if isinstance(data, dict) else {}


def read_list(source: PluginSource) -> dict[str, dict[str, Any]]:
    """The entries of the last list of a source, by name. An entry with a fault is left out. It uses no network."""
    data = read_json(source.list_file)
    if source.official and source.name in RELEASE_LISTS:
        # After an update of FreeMoCap on an offline computer, the list of the release is the newer one.
        release = read_json(RELEASE_LISTS[source.name])
        if str(data.get("updated", "")) < str(release.get("updated", "")):
            data = release
    entries, found = data.get("plugins"), {}
    for entry in entries if isinstance(entries, list) else []:
        if (
            isinstance(entry, dict)
            and all(isinstance(entry.get(key), str) for key in ENTRY_TEXTS)
            and NAME.fullmatch(entry["name"])
            and isinstance(entry.get("systems"), list)
            and isinstance(entry.get("files"), dict)
            and _is_archive(entry["archive"], source)
        ):
            found[entry["name"]] = entry
        else:
            logger.warning(
                "An entry of the plugin source %s is not valid: %s",
                source.name,
                entry.get("name") if isinstance(entry, dict) else entry,
            )
    return found


def _is_archive(archive: str, source: PluginSource) -> bool:
    """An https address, or a file in the folder of the source. A list from the web must not make Windows open another computer."""
    if archive.startswith("https://"):
        return True
    path = PureWindowsPath(archive)
    return source.folder is not None and not path.anchor and ".." not in path.parts


def refresh_lists(*, force: bool = False) -> str | None:
    """Get the list of each source, one time each day or at once with `force`. Return why some did not work, or None.

    A source that does not answer keeps its last list, and does not stop the others. No list comes from the network when the user
    stopped the online checks, but a folder needs no network.
    """
    from skellytracker.core.detectors.sources import online

    look_online, problems = online(), []
    for source in list_plugin_sources():
        if source.enabled and (
            source.folder is not None
            or (look_online and (force or not _is_recent(source)))
        ):
            problems.append(_refresh(source))
    return " ".join(filter(None, problems)) or None


def _refresh(source: PluginSource) -> str | None:
    file = source.list_file
    try:
        body = (
            _get(source.address)
            if source.folder is None
            else (source.folder / FOLDER_LIST).read_bytes()
        )
        if len(body) > MAX_LIST_BYTES:
            raise ValueError("the list is too large")
        if not _is_list(body):
            raise ValueError("the answer is not a list of plugins")
        file.parent.mkdir(parents=True, exist_ok=True)
        temporary = file.with_suffix(".tmp")
        temporary.write_bytes(body)
        os.replace(temporary, file)
    except Exception as error:  # noqa: BLE001 - the last list stays, and the user sees the reason
        logger.warning("Could not get %s: %s", source.address, error)
        place = source.folder or urllib.parse.urlsplit(source.address).hostname
        return f"Could not get the list of plugins from {place} ({error})."
    return None


def _is_list(body: bytes) -> bool:
    try:
        data = json.loads(body)
    except ValueError:
        return False
    return (
        isinstance(data, dict)
        and isinstance(data.get("updated"), str)
        and isinstance(data.get("plugins"), list)
    )


def _is_recent(source: PluginSource) -> bool:
    try:
        age = time.time() - source.list_file.stat().st_mtime
        return 0 <= age < REFRESH_AFTER_SECONDS
    except OSError:
        return False


def _get(address: str) -> bytes:
    from skellytracker.core.library import https_opener

    with https_opener().open(address, timeout=30) as response:
        return response.read(MAX_LIST_BYTES + 1)
