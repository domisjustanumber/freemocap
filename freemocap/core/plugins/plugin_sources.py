"""The plugin sources: the lists of plugins that FreeMoCap reads. The rules are those of the pipeline sources of SkellyTracker.

`plugin_sources.yaml` beside this module has the sources of the project, `prod` and `experimental`. `plugin_sources.yaml` in the
downloads folder has those of the user, and a person can edit it. SkellyTracker knows no plugin, so its `sources.yaml` cannot hold them.
The source gives the label, and never the list itself. One switch stops the online checks of both kinds.
"""
import logging
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

from freemocap.core.tracking.tracking_folders import tracking_downloads_folder

logger = logging.getLogger(__name__)

PROJECT_SOURCES = Path(__file__).with_name("plugin_sources.yaml")
_NAME = re.compile(r"[a-z0-9][a-z0-9-]{0,62}")
_FIELDS = {"address", "experimental", "enabled"}


class PluginError(RuntimeError):
    """A sentence for the user."""


@dataclass(frozen=True)
class PluginSource:
    name: str
    address: str
    """The `https` address of a list, or a folder on the computer or the network with the list `plugins.json`."""
    experimental: bool
    """A label for the user."""
    enabled: bool
    """False: no online check. The last list stays."""
    official: bool
    """The source comes with FreeMoCap."""

    @property
    def folder(self) -> Path | None:
        return None if self.address.startswith("https://") else Path(self.address)

    @property
    def list_file(self) -> Path:
        """The last list that came from the source."""
        return tracking_downloads_folder() / "plugin_lists" / f"{self.name}.json"


def user_sources_file() -> Path:
    return tracking_downloads_folder() / PROJECT_SOURCES.name


def _rows(path: Path) -> dict[str, Any]:
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
        return dict(data.get("sources") or {})
    except FileNotFoundError:
        return {}
    except (OSError, ValueError, TypeError, AttributeError, yaml.YAMLError) as error:
        raise PluginError(f"FreeMoCap cannot read {path}: {error}") from error


def _user_rows() -> dict[str, Any]:
    try:
        return _rows(user_sources_file())
    except PluginError as error:
        logger.warning("%s", error)
        return {}


def _source(name: Any, row: Any, *, official: bool) -> PluginSource | None:
    if isinstance(row, dict) and not set(row) - _FIELDS:
        address = row.get("address")
        experimental = row.get("experimental", official and name == "experimental")
        enabled = row.get("enabled", True)
        if (
            isinstance(name, str)
            and _NAME.fullmatch(name)
            and isinstance(address, str)
            and (address.startswith("https://") or Path(address).is_absolute())
            and isinstance(experimental, bool)
            and isinstance(enabled, bool)
        ):
            return PluginSource(name, address, experimental, enabled, official)
    logger.warning("The plugin source %s is not valid", name)
    return None


def list_plugin_sources() -> list[PluginSource]:
    """The sources of the project, then those of the user. This is also the order for two plugins with one name."""
    project = _rows(PROJECT_SOURCES)
    found = [_source(name, row, official=True) for name, row in project.items()]
    found += [
        _source(name, row, official=False)
        for name, row in _user_rows().items()
        if name not in project
    ]
    return [source for source in found if source is not None]


def skipped_plugin_sources() -> list[str]:
    """The sources of the user that FreeMoCap does not use, because the project has a source with the same name."""
    return sorted(set(_rows(PROJECT_SOURCES)) & set(_user_rows()))


def _write(rows: dict[str, Any]) -> None:
    file = user_sources_file()
    file.parent.mkdir(parents=True, exist_ok=True)
    temporary = file.with_suffix(".tmp")
    text = yaml.safe_dump({"sources": rows}, sort_keys=False, allow_unicode=True)
    temporary.write_text(text, encoding="utf-8")
    os.replace(temporary, file)


def add_plugin_source(address: str, *, experimental: bool = False) -> None:
    """Add a list of plugins. It uses no network."""
    address = address.strip().strip('"')
    if not address.startswith("https://") and not (
        Path(address).is_absolute() and Path(address).is_dir()
    ):
        raise PluginError(
            f"{address or 'An empty address'} is not a list of plugins. Give an address that starts with https://, or a folder with the file plugins.json."
        )
    if any(
        source.address.lower() == address.lower() for source in list_plugin_sources()
    ):
        raise PluginError(f"{address} is in the list already.")
    rows = _rows(user_sources_file())
    taken = {*rows, *_rows(PROJECT_SOURCES)}
    short = address.lower().removeprefix("https://")
    base = re.sub(r"[^a-z0-9]+", "-", short).strip("-")[:58].strip("-") or "source"
    names = (base, *(f"{base}-{number}" for number in range(2, 1000)))
    name = next(name for name in names if name not in taken)
    _write(rows | {name: {"address": address, "experimental": experimental}})


def _own_rows(name: str) -> dict[str, Any]:
    rows = _rows(user_sources_file())
    if not isinstance(rows.get(name), dict):
        raise PluginError(f"You have no plugin source {name}.")
    return rows


def update_plugin_source(
    name: str, *, experimental: bool | None = None, enabled: bool | None = None
) -> None:
    """Change a source of the user. None keeps a value."""
    rows = _own_rows(name)
    changes = {"experimental": experimental, "enabled": enabled}
    rows[name] |= {key: value for key, value in changes.items() if value is not None}
    _write(rows)


def remove_plugin_source(name: str) -> None:
    """Forget a source of the user. The plugins that came from it stay."""
    rows = _own_rows(name)
    source = _source(name, rows.pop(name), official=False)
    _write(rows)
    if source is not None:
        source.list_file.unlink(missing_ok=True)
