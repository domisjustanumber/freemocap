"""The plugins on this computer and in the store list: what there is, where it came from, its install and its removal.

`specs/plugins/sources.md` has the rules. In the downloads folder:

    plugins/<name>/        one plugin with its own Python; the user can copy a plugin here
    plugin_data/<name>/    what the plugin remembers, for example a sign-in
    plugin_store.json      the last store list
    plugin_records.json    which plugins FreeMoCap downloaded, and which ones the user allowed
"""
import hashlib
import json
import logging
import os
import shutil
import tempfile
import threading
import zipfile
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

from freemocap_plugin import INTERFACE
from freemocap_plugin.description import (
    NAME,
    Description,
    DescriptionError,
    read_description,
    why_not,
)

from freemocap.core.tracking.tracking_folders import tracking_downloads_folder

logger = logging.getLogger(__name__)

Origin = Literal["official", "official_by_hand", "by_hand"]


class PluginError(RuntimeError):
    """A sentence for the user."""


@dataclass(frozen=True)
class Plugin:
    name: str
    title: str
    summary: str
    type: str
    version: str
    """The version on this computer, or the one in the store when there is none here."""
    author: str | None
    origin: Origin | None
    """Where the plugin on this computer came from. None when there is none here."""
    ready: bool
    """It can launch. A plugin in the folder with no Python environment is not ready: an install makes that."""
    update: str | None
    """A newer version in the store. Only for a plugin that FreeMoCap downloaded, so an update never replaces the files of the user."""
    problem: str | None
    """Why this FreeMoCap or this computer cannot run it."""
    ask_first: bool
    """The user must allow the first launch, because FreeMoCap did not download these files."""
    download_bytes: int | None
    installed_bytes: int | None
    has_data: bool
    folder: str


def plugins_folder() -> Path:
    return tracking_downloads_folder() / "plugins"


def data_folder(name: str) -> Path:
    return tracking_downloads_folder() / "plugin_data" / name


def _store_file() -> Path:
    return tracking_downloads_folder() / "plugin_store.json"


def _records_file() -> Path:
    # Outside `plugins/`: a plugin that the user copies must not bring its own word that it is official.
    return tracking_downloads_folder() / "plugin_records.json"


def _json(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as error:
        logger.warning("Could not read %s: %s", path.name, error)
        return {}
    return data if isinstance(data, dict) else {}


_RECORDS_LOCK = threading.Lock()


def _record(name: str, record: dict[str, Any] | None) -> None:
    with _RECORDS_LOCK:
        records = {
            key: value for key, value in _json(_records_file()).items() if key != name
        }
        if record is not None:
            records[name] = record
        temporary = _records_file().with_suffix(".tmp")
        temporary.write_text(json.dumps(records, indent=2), encoding="utf-8")
        os.replace(temporary, _records_file())


def _store() -> dict[str, dict[str, Any]]:
    """The entries of the store list by name. An entry with a fault is left out."""
    found = {}
    for entry in _json(_store_file()).get("plugins", []):
        texts = (
            "name",
            "title",
            "type",
            "summary",
            "version",
            "interface",
            "archive",
            "sha256",
        )
        if (
            isinstance(entry, dict)
            and all(isinstance(entry.get(key), str) for key in texts)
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


def _files(folder: Path) -> dict[str, str]:
    """The SHA-256 of each file of a plugin, but not of its Python and its packages."""
    from skellytracker.core.library import ENVIRONMENT_FOLDERS

    found = {}
    for place, folders, files in os.walk(folder):
        folders[:] = [
            name
            for name in folders
            if name not in (*ENVIRONMENT_FOLDERS, "__pycache__")
        ]
        for name in files:
            path = Path(place, name)
            found[path.relative_to(folder).as_posix()] = hashlib.sha256(
                path.read_bytes()
            ).hexdigest()
    found.pop(MARKER, None)
    return found


def _digest(files: dict[str, str]) -> str:
    return hashlib.sha256(json.dumps(files, sort_keys=True).encode()).hexdigest()


MARKER = "freemocap-installed.txt"
"""The install writes it last. It has the SHA-256 of `uv.lock`, so other packages in a new version need a new install."""


def python_of(folder: Path) -> Path | None:
    """The Python of a plugin with a complete install, also when the folder moved."""
    from skellytracker.core.library import environment_python

    try:
        complete = (folder / MARKER).read_text(encoding="utf-8").strip() == _lock_hash(
            folder
        )
        return environment_python(folder) if complete else None
    except OSError:
        return None


def _lock_hash(folder: Path) -> str:
    return hashlib.sha256((folder / "uv.lock").read_bytes()).hexdigest()


def read_plugins() -> list[Plugin]:
    """Each plugin in the folder and in the store list, by title. It uses no network and starts nothing."""
    store, records, here = _store(), _json(_records_file()), {}
    if plugins_folder().is_dir():
        for folder in plugins_folder().iterdir():
            if folder.is_dir() and not folder.name.startswith("."):
                here[folder.name] = _here(
                    folder, store.get(folder.name), records.get(folder.name)
                )
    absent = [_absent(entry) for name, entry in store.items() if name not in here]
    return sorted([*here.values(), *absent], key=lambda plugin: plugin.title.lower())


def _here(folder: Path, offer: dict[str, Any] | None, record: Any) -> Plugin:
    problem, python = None, None
    try:
        about = read_description(folder)
        if about.name != folder.name:
            raise DescriptionError(
                f"The folder {folder.name} must have the name {about.name}."
            )
        problem = why_not(about, INTERFACE)
        python = python_of(folder)
    except DescriptionError as error:
        problem = str(error)
        about = Description(folder.name, folder.name, "", "", INTERFACE, "", "", (), {})
    files = _files(folder)
    record = (
        record
        if isinstance(record, dict) and record.get("files") == _digest(files)
        else {}
    )
    origin: Origin = "by_hand"
    if record.get("downloaded"):
        origin = "official"
    elif offer is not None and offer["files"] == files:
        origin = "official_by_hand"
    update = (
        offer["version"]
        if origin == "official"
        and offer is not None
        and offer["version"] != about.version
        else None
    )
    sizes = offer or {}
    return Plugin(
        name=folder.name,
        title=about.title,
        summary=about.summary,
        type=about.type,
        version=about.version,
        author=sizes.get("author") if origin != "by_hand" else None,
        origin=origin,
        ready=python is not None and problem is None,
        update=update,
        problem=problem,
        ask_first=not record,
        download_bytes=sizes.get("download_bytes") if origin != "by_hand" else None,
        installed_bytes=sizes.get("installed_bytes") if origin != "by_hand" else None,
        has_data=data_folder(folder.name).is_dir(),
        folder=str(folder),
    )


def _absent(entry: dict[str, Any]) -> Plugin:
    about = Description(
        entry["name"],
        entry["title"],
        entry["type"],
        entry["version"],
        entry["interface"],
        "",
        entry["summary"],
        tuple(entry["systems"]),
        {},
    )
    return Plugin(
        name=about.name,
        title=about.title,
        summary=about.summary,
        type=about.type,
        version=about.version,
        author=entry.get("author"),
        origin=None,
        ready=False,
        update=None,
        problem=why_not(about, INTERFACE),
        ask_first=False,
        download_bytes=entry.get("download_bytes"),
        installed_bytes=entry.get("installed_bytes"),
        has_data=data_folder(about.name).is_dir(),
        folder=str(plugins_folder() / about.name),
    )


def find_plugin(name: str) -> Plugin:
    for plugin in read_plugins():
        if plugin.name == name:
            return plugin
    raise PluginError(f"There is no plugin {name}.")


def allow(name: str) -> None:
    """The user allowed this plugin with the files that it has now. Changed files need a new word."""
    _record(
        name, {"files": _digest(_files(plugins_folder() / name)), "downloaded": False}
    )


def install(
    name: str, *, progress: Any = lambda phase: None, cancel: Any = None
) -> None:
    """Make the Python environment of a plugin in the folder, or download the plugin of the store with its packages.

    An update goes to its place only when it is complete, so an update that stops leaves the old version working.
    """
    from skellytracker.core.library import delete_folder

    plugin = find_plugin(name)
    if plugin.problem:
        raise PluginError(plugin.problem)
    folder = plugins_folder() / name
    if plugin.origin is not None and plugin.update is None:
        progress("install")
        _make_environment(folder, cancel)
        return
    entry = _store()[name]
    plugins_folder().mkdir(parents=True, exist_ok=True)
    for left in plugins_folder().glob(
        ".install-*"
    ):  # an install that a crash stopped; only one runs at a time
        delete_folder(left)
    stage = Path(tempfile.mkdtemp(dir=plugins_folder(), prefix=".install-"))
    try:
        progress("download")
        new = stage / "new"
        _unpack(entry, stage / "plugin.zip", new, cancel)
        progress("install")
        _make_environment(new, cancel)
        if folder.exists():
            folder.rename(stage / "old")
        try:
            new.rename(folder)
        except OSError:
            if (stage / "old").exists():
                (stage / "old").rename(folder)
            raise
        _record(name, {"files": _digest(_files(folder)), "downloaded": True})
    except PermissionError as error:
        raise PluginError(
            "Another program uses the files of the plugin. Try again when it ends."
        ) from error
    finally:
        delete_folder(stage)


def _unpack(entry: dict[str, Any], target: Path, folder: Path, cancel: Any) -> None:
    from skellytracker.core.library import fetch

    archive = entry["archive"]
    if archive.startswith("https://"):
        fetch(archive, entry["sha256"], target, cancel=cancel)
    else:  # a path beside the list, for a store that is a folder on the computer
        shutil.copyfile(_store_file().parent / archive, target)
        if hashlib.sha256(target.read_bytes()).hexdigest() != entry["sha256"]:
            raise PluginError(
                f"The file of the plugin {entry['title']} is not the file of the store."
            )
    with zipfile.ZipFile(target) as opened:
        opened.extractall(folder)  # it drops `..` and absolute paths
    try:
        about = read_description(folder)
    except DescriptionError as error:
        raise PluginError(str(error)) from error
    if about.name != entry["name"] or about.version != entry["version"]:
        raise PluginError(
            f"The file of the plugin {entry['title']} holds {about.name} {about.version}."
        )


def _make_environment(folder: Path, cancel: Any) -> None:
    from skellytracker.core.library import make_environment

    (folder / MARKER).unlink(missing_ok=True)
    make_environment(folder, cancel=cancel)
    (folder / MARKER).write_text(_lock_hash(folder), encoding="utf-8")


def remove(name: str, *, with_data: bool = False) -> None:
    """Delete a plugin, and with `with_data` also what it remembers. The imported models stay."""
    from skellytracker.core.library import delete_folder

    plugin = find_plugin(name)
    if plugin.origin is None and not (with_data and plugin.has_data):
        raise PluginError(f"{plugin.title} is not on this computer.")
    folder = plugins_folder() / name
    (folder / MARKER).unlink(
        missing_ok=True
    )  # a removal that stops leaves no plugin that looks complete
    try:
        delete_folder(folder)
        if with_data:
            delete_folder(data_folder(name))
    except OSError as error:
        raise PluginError(
            f"Another program uses the files of {plugin.title}. Try again when it ends."
        ) from error
    _record(name, None)
