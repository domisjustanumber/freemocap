"""The store list: the plugins that FreeMoCap offers.

`plugin_sources.yaml` has the address of the list. `plugin_store.json` beside this module is the list itself: the address leads
to that file on GitHub, and each release holds the copy of its own day for a computer that is offline.
`tools/add_plugin_to_store.py` writes its entries.
"""
import json
import logging
import os
import time
import urllib.parse
from pathlib import Path
from typing import Any

import yaml
from freemocap_plugin_kit.description import NAME

from freemocap.core.tracking.tracking_folders import tracking_downloads_folder

logger = logging.getLogger(__name__)

SOURCES_FILE = Path(__file__).with_name("plugin_sources.yaml")
RELEASE_LIST = Path(__file__).with_name("plugin_store.json")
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


def store_file() -> Path:
    """The last list that came from the address."""
    return tracking_downloads_folder() / "plugin_store.json"


def store_address() -> str:
    sources = yaml.safe_load(SOURCES_FILE.read_text(encoding="utf-8"))["sources"]
    return sources["store"]["address"]


def read_json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as error:
        logger.warning("Could not read %s: %s", path.name, error)
        return {}
    return data if isinstance(data, dict) else {}


def read_store() -> dict[str, dict[str, Any]]:
    """The entries of the store list by name. An entry with a fault is left out. It uses no network."""
    data, release = read_json(store_file()), read_json(RELEASE_LIST)
    # After an update of FreeMoCap on an offline computer, the list of the release is the newer one.
    # A list with no time is one that a person put there, so it wins.
    if not data or str(data.get("updated", "~")) < release["updated"]:
        data = release
    entries, found = data.get("plugins"), {}
    for entry in entries if isinstance(entries, list) else []:
        if (
            isinstance(entry, dict)
            and all(isinstance(entry.get(key), str) for key in ENTRY_TEXTS)
            and NAME.fullmatch(entry["name"])
            and isinstance(entry.get("systems"), list)
            and isinstance(entry.get("files"), dict)
        ):
            found[entry["name"]] = entry
        else:
            logger.warning(
                "An entry of the store list is not valid: %s",
                entry.get("name") if isinstance(entry, dict) else entry,
            )
    return found


def refresh_store(*, force: bool = False) -> str | None:
    """Get the store list, one time each day or at once with `force`. Return why it did not work, or None.

    It uses no network when the user stopped the online checks. The last list stays after an error.
    """
    from skellytracker.core.detectors.sources import online

    if not online() or (not force and _is_recent()):
        return None
    address = store_address()
    try:
        body = _get(address)
        if not _is_list(body):
            raise ValueError("the answer is not a list of plugins")
        store_file().parent.mkdir(parents=True, exist_ok=True)
        temporary = store_file().with_suffix(".tmp")
        temporary.write_bytes(body)
        os.replace(temporary, store_file())
    except Exception as error:  # noqa: BLE001 - the last list stays, and the user sees the reason
        logger.warning("Could not get %s: %s", address, error)
        host = urllib.parse.urlsplit(address).hostname
        return f"Could not get the list of plugins from {host} ({error})."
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


def _is_recent() -> bool:
    try:
        return 0 <= time.time() - store_file().stat().st_mtime < REFRESH_AFTER_SECONDS
    except OSError:
        return False


def _get(address: str) -> bytes:
    from skellytracker.core.library import https_opener

    with https_opener().open(address, timeout=30) as response:
        body = response.read(MAX_LIST_BYTES + 1)
    if len(body) > MAX_LIST_BYTES:
        raise ValueError("the list is too large")
    return body
