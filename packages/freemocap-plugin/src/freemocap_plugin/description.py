"""The description of a plugin: the table `[tool.freemocap.plugin]` of its `pyproject.toml`. Python 3.11 or newer."""
from __future__ import annotations

import platform
import re
import sys
import tomllib
from dataclasses import dataclass
from typing import Any, TYPE_CHECKING

if TYPE_CHECKING:
    from pathlib import Path

NAME = re.compile(r"[a-z][a-z0-9-]{0,39}")
MODULE = re.compile(r"[A-Za-z_]\w*(\.[A-Za-z_]\w*)*")
VERSION = re.compile(r"(\d+)\.(\d+)\.(\d+)(?:-alpha\.(\d+))?")
SYSTEMS = ("windows-x86_64", "macos-arm64", "linux-x86_64")
KNOWN_TYPES = ("converter",)
RESERVED_NAMES = ("user", "skellytracker", "freemocap")
"""Names that a source of models has already."""
WINDOWS_NAMES = re.compile(r"con|prn|aux|nul|com[0-9]|lpt[0-9]")
"""Older versions of Windows refuse a file or a folder with one of these names."""


class DescriptionError(ValueError):
    """The description is not valid. The text is for the author of the plugin."""


@dataclass(frozen=True)
class Description:
    name: str
    title: str
    type: str
    version: str
    interface: str
    module: str
    summary: str
    systems: tuple[str, ...]
    writes: dict[str, str]


def read_description(folder: Path) -> Description:
    try:
        project = tomllib.loads((folder / "pyproject.toml").read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError) as error:
        raise DescriptionError(
            f"{folder} has no pyproject.toml that can be read: {error}"
        ) from error
    table = project.get("tool", {}).get("freemocap", {}).get("plugin")
    if not isinstance(table, dict):
        raise DescriptionError(
            f"{folder / 'pyproject.toml'} has no table [tool.freemocap.plugin]."
        )
    version = project.get("project", {}).get("version")

    def text(key: str) -> str:
        value = table.get(key)
        if not isinstance(value, str) or not value.strip():
            raise DescriptionError(f"[tool.freemocap.plugin] needs a text for `{key}`.")
        return value

    if not isinstance(version, str):
        raise DescriptionError("[project] needs a `version`.")
    name, interface, module = text("name"), text("interface"), text("module")
    if (
        not NAME.fullmatch(name)
        or name in RESERVED_NAMES
        or WINDOWS_NAMES.fullmatch(name)
    ):
        raise DescriptionError(
            f"`{name}` is not a plugin name: use a to z, 0 to 9 and `-`, start with a letter, and take no name of FreeMoCap or Windows."
        )
    if not VERSION.fullmatch(interface):
        raise DescriptionError(
            f"`interface` is {interface}, which is not a version of FreeMoCap."
        )
    if not MODULE.fullmatch(module):
        raise DescriptionError(
            f"`module` is {module}, which is not the name of a Python module."
        )
    systems = table.get("systems")
    if not isinstance(systems, list) or not systems or not set(systems) <= set(SYSTEMS):
        raise DescriptionError(f"`systems` needs one or more of {', '.join(SYSTEMS)}.")
    writes: Any = table.get("writes", {})
    if not isinstance(writes, dict) or not all(
        isinstance(value, str) and VERSION.fullmatch(value) for value in writes.values()
    ):
        raise DescriptionError("`writes` needs a version for each format.")
    if text("type") == "converter" and set(writes) != {"sidecar", "pipeline"}:
        raise DescriptionError(
            "`writes` of a converter plugin needs `sidecar` and `pipeline`."
        )
    return Description(
        name,
        text("title"),
        text("type"),
        version,
        interface,
        module,
        text("summary"),
        tuple(systems),
        dict(writes),
    )


def why_not(
    description: Description, interface: str, system: str | None = None
) -> str | None:
    """The reason, for the user, why this FreeMoCap cannot launch the plugin, or None."""
    system = system or this_system()
    if description.type not in KNOWN_TYPES:
        return f"{description.title} needs a newer FreeMoCap: this one does not know plugins of the type {description.type}."
    if system not in description.systems:
        return f"{description.title} does not run on this type of computer."
    if not speaks(interface, description.interface):
        return f"{description.title} needs the plugin interface of FreeMoCap {description.interface}. This FreeMoCap has {interface}."
    return None


def speaks(ours: str, needed: str) -> bool:
    """True when a FreeMoCap with the interface `ours` runs a plugin that needs `needed`."""
    have, need = VERSION.fullmatch(ours), VERSION.fullmatch(needed)
    if have is None or need is None:
        return False
    if have[4] or need[4]:  # a draft promises nothing to another draft
        return ours == needed
    return have[1] == need[1] and tuple(map(int, have.groups()[:3])) >= tuple(
        map(int, need.groups()[:3])
    )


def this_system() -> str:
    names = {"win32": "windows", "darwin": "macos"}
    machine = {"amd64": "x86_64", "aarch64": "arm64"}.get(
        platform.machine().lower(), platform.machine().lower()
    )
    return f"{names.get(sys.platform, sys.platform)}-{machine}"
