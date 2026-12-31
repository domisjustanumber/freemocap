"""The plugins on this computer and in the lists of the sources: what there is, where it came from, its install and its removal.

`specs/plugins/sources.md` has the rules. In the downloads folder:

    plugins/<name>/        one plugin with its own Python; the user can copy a plugin here
    plugin_data/<name>/    what the plugin remembers, for example a sign-in
    plugin_sources.yaml    the sources that the user added
    plugin_lists/          the last list of each source
    plugin_records.json    from which source FreeMoCap downloaded each plugin, and which ones the user allowed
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

from freemocap_plugin_kit import INTERFACE
from freemocap_plugin_kit.description import (
    Description,
    DescriptionError,
    read_description,
    why_not,
)

from freemocap.core.plugins.plugin_sources import (
    PluginError,
    PluginSource,
    list_plugin_sources,
)
from freemocap.core.plugins.plugin_store import read_json, read_list
from freemocap.core.tracking.tracking_folders import tracking_downloads_folder

logger = logging.getLogger(__name__)

Origin = Literal["official", "official_by_hand", "source", "by_hand"]
"""`official` is each source of the project, also the experimental one: it tells who gave the files, not how good they are."""

Offers = list[tuple[PluginSource, dict[str, dict[str, Any]]]]
"""Each source with its entries, in the order in which a source wins a name."""


@dataclass(frozen=True)
class Plugin:
    name: str
    title: str
    summary: str
    type: str
    version: str
    """The version on this computer, or the one on offer when there is none here."""
    author: str | None
    origin: Origin | None
    """Where the plugin on this computer came from. None when there is none here."""
    source: str | None
    """The address of the source of the user that has the plugin, or that it came from. None for a plugin of the project."""
    experimental: bool
    """The label of its source."""
    ready: bool
    """It can launch. A plugin in the folder with no Python environment is not ready: an install makes that."""
    update: str | None
    """Another version in the source that it came from. Only for a plugin that FreeMoCap downloaded, so an update never replaces the files of the user."""
    problem: str | None
    """Why this FreeMoCap or this computer cannot run it."""
    ask_first: bool
    """The user must allow the first launch, because these files are not from a source of the project."""
    download_bytes: int | None
    installed_bytes: int | None
    has_data: bool
    folder: str


def plugins_folder() -> Path:
    return tracking_downloads_folder() / "plugins"


def data_folder(name: str) -> Path:
    return tracking_downloads_folder() / "plugin_data" / name


def _records_file() -> Path:
    # Outside `plugins/`: a plugin that the user copies must not bring its own word that it is official.
    return tracking_downloads_folder() / "plugin_records.json"


_RECORDS_LOCK = threading.Lock()


def _record(name: str, record: dict[str, Any] | None) -> None:
    with _RECORDS_LOCK:
        records = {
            key: value
            for key, value in read_json(_records_file()).items()
            if key != name
        }
        if record is not None:
            records[name] = record
        temporary = _records_file().with_suffix(".tmp")
        temporary.write_text(json.dumps(records, indent=2), encoding="utf-8")
        os.replace(temporary, _records_file())


def hashes_of(folder: Path) -> dict[str, str]:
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


def _offers() -> Offers:
    """What each source has now. A source that the user switched off offers nothing new, but a plugin that came from it keeps its facts."""
    return [(source, read_list(source)) for source in list_plugin_sources()]


def _key(source: PluginSource) -> str:
    # The name of a source of the user can come back with another address, so a record holds the address.
    return source.name if source.official else source.address


def _offer_for(name: str, offers: Offers) -> tuple[PluginSource, dict[str, Any]] | None:
    """The first source with this name wins: published, experimental, then those of the user. So no other source can replace a plugin of the project."""
    return next(
        (
            (source, entries[name])
            for source, entries in offers
            if source.enabled and name in entries
        ),
        None,
    )


def read_plugins() -> list[Plugin]:
    """Each plugin in the folder and in the lists, by title. It uses no network and starts nothing."""
    offers, records, here = _offers(), read_json(_records_file()), {}
    if plugins_folder().is_dir():
        for folder in plugins_folder().iterdir():
            if folder.is_dir() and not folder.name.startswith("."):
                here[folder.name] = _here(folder, offers, records.get(folder.name))
    names = {name for _, entries in offers for name in entries} - set(here)
    absent = [_absent(*offer) for name in names if (offer := _offer_for(name, offers))]
    return sorted([*here.values(), *absent], key=lambda plugin: plugin.title.lower())


def _came_from(
    name: str, files: dict[str, str], offers: Offers, record: dict[str, Any]
) -> tuple[Origin, PluginSource | None, dict[str, Any] | None]:
    """Where a plugin on this computer came from, with the source and the entry that has its updates and its sizes."""
    if key := record.get("source"):
        for source, entries in offers:
            if _key(source) == key and name in entries:
                return (
                    "official" if source.official else "source",
                    source,
                    entries[name],
                )
        own = next((source for source, _ in offers if _key(source) == key), None)
        if "://" in key or Path(key).is_absolute():
            return "source", own, None
        # A plugin that moved from the experimental list to the published one gets its updates there.
        source, entry = _offer_for(name, [o for o in offers if o[0].official]) or (
            own,
            None,
        )
        return "official", source, entry
    for source, entries in offers:
        if source.official and name in entries and entries[name]["files"] == files:
            return "official_by_hand", source, entries[name]
    return "by_hand", None, None


def _here(folder: Path, offers: Offers, record: Any) -> Plugin:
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
    files = hashes_of(folder)
    if not isinstance(record, dict) or record.get("files") != _digest(files):
        record = {}
    origin, source, entry = _came_from(folder.name, files, offers, record)
    downloaded = origin in ("official", "source")
    update = (
        entry["version"]
        if downloaded and entry is not None and entry["version"] != about.version
        else None
    )
    facts = entry or {}
    return Plugin(
        name=folder.name,
        title=about.title,
        summary=about.summary,
        type=about.type,
        version=about.version,
        author=facts.get("author"),
        origin=origin,
        source=record["source"] if origin == "source" else None,
        experimental=source is not None and source.experimental,
        ready=python is not None and problem is None,
        update=update,
        problem=problem,
        ask_first=origin != "official" and not record.get("allowed"),
        download_bytes=facts.get("download_bytes"),
        installed_bytes=facts.get("installed_bytes"),
        has_data=data_folder(folder.name).is_dir(),
        folder=str(folder),
    )


def _absent(source: PluginSource, entry: dict[str, Any]) -> Plugin:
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
        source=None if source.official else source.address,
        experimental=source.experimental,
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
    files, old = _digest(hashes_of(plugins_folder() / name)), None
    record = read_json(_records_file()).get(name)
    if isinstance(record, dict) and record.get("files") == files:
        old = record.get("source")
    _record(name, {"files": files, "source": old, "allowed": True})


def install(
    name: str, *, progress: Any = lambda phase: None, cancel: Any = None
) -> None:
    """Make the Python environment of a plugin in the folder, or download the plugin of a source with its packages.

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
    offers = _offers()
    if plugin.origin is None:
        found = _offer_for(name, offers)
    else:
        record = read_json(_records_file()).get(name) or {}
        found = _came_from(name, {}, offers, record)[1:]
    if found is None or found[1] is None:
        raise PluginError(f"No source has {plugin.title} now.")
    source, entry = found
    plugins_folder().mkdir(parents=True, exist_ok=True)
    for left in plugins_folder().glob(
        ".install-*"
    ):  # an install that a crash stopped; only one runs at a time
        delete_folder(left)
    stage = Path(tempfile.mkdtemp(dir=plugins_folder(), prefix=".install-"))
    try:
        progress("download")
        new = stage / "new"
        _unpack(source, entry, stage / "plugin.zip", new, cancel)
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
        _record(name, {"files": _digest(hashes_of(folder)), "source": _key(source)})
    except PermissionError as error:
        raise PluginError(
            "Another program uses the files of the plugin. Try again when it ends."
        ) from error
    finally:
        delete_folder(stage)


def _unpack(
    source: PluginSource, entry: dict[str, Any], target: Path, folder: Path, cancel: Any
) -> None:
    from skellytracker.core.library import fetch

    archive = entry["archive"]
    if archive.startswith("https://"):
        fetch(archive, entry["sha256"], target, cancel=cancel)
    else:  # a file in the folder of the source: `read_list` checked the path
        shutil.copyfile(source.folder / archive, target)
        if hashlib.sha256(target.read_bytes()).hexdigest() != entry["sha256"]:
            raise PluginError(
                f"The file of the plugin {entry['title']} is not the file of its list."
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
