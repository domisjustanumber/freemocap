"""Make the zip of a plugin for its release: `python -m freemocap_plugin_kit.pack <plugin folder> <output folder>`. Python 3.11 or newer.

The zip has `pyproject.toml`, `uv.lock`, each wheel, `LICENSE` and the package of the module. The table `[tool.freemocap.pack]` can add
files from beside the plugin folder with `include`, and leave files out with `exclude`. Both are lists of patterns, relative to the plugin
folder. The path in the zip has no `../`, so `../LICENSE` becomes `LICENSE`. The same files always give the same zip.
"""
from __future__ import annotations

import argparse
import hashlib
import tomllib
import zipfile
from pathlib import Path

from freemocap_plugin_kit.description import DescriptionError, read_description


def plugin_files(folder: Path) -> dict[str, Path]:
    """Each file of the zip, by its path in the zip."""
    module = read_description(folder).module.partition(".")[0]
    project = tomllib.loads((folder / "pyproject.toml").read_text(encoding="utf-8"))
    table = project["tool"]["freemocap"].get("pack", {})
    found: dict[str, Path] = {}
    patterns = ["pyproject.toml", "uv.lock", "*.whl", "LICENSE", f"{module}/**/*"]
    for pattern in [*patterns, *table.get("include", [])]:
        above, inside = folder, pattern
        while inside.startswith("../"):
            above, inside = above.parent, inside[3:]
        files = [path for path in above.glob(inside) if path.is_file()]
        if not files and pattern not in patterns:
            raise DescriptionError(f"`include` has {pattern}, which finds no file.")
        found |= {path.relative_to(above).as_posix(): path for path in files}
    for pattern in ["**/__pycache__/**/*", *table.get("exclude", [])]:
        above, inside = folder, pattern
        while inside.startswith("../"):
            above, inside = above.parent, inside[3:]
        for path in above.glob(inside):
            found.pop(path.relative_to(above).as_posix(), None)
    for needed in ("uv.lock", "LICENSE", f"{module}/__init__.py"):
        if needed not in found:
            raise DescriptionError(f"The zip would have no {needed}.")
    if "source = { git" in found["uv.lock"].read_text(encoding="utf-8"):
        raise DescriptionError(
            "uv.lock has a package from git. The computer of a user can have no git."
        )
    return dict(sorted(found.items()))


def pack(folder: Path, out: Path) -> Path:
    """Write the zip into `out`, and return its path."""
    about, files = read_description(folder), plugin_files(folder)
    target = out / f"{about.name}-plugin-{about.version}.zip"
    out.mkdir(parents=True, exist_ok=True)
    # No compression: the bytes of a compressed file depend on the version of zlib.
    with zipfile.ZipFile(target, "w", zipfile.ZIP_STORED) as archive:
        for name, path in files.items():
            entry = zipfile.ZipInfo(name)  # it has a fixed date
            entry.create_system = 3  # the same on each system
            entry.external_attr = 0o644 << 16
            archive.writestr(entry, path.read_bytes())
    return target


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=(__doc__ or "").splitlines()[0])
    parser.add_argument("folder", type=Path)
    parser.add_argument("out", type=Path)
    options = parser.parse_args()
    written = pack(options.folder.resolve(), options.out)
    print(written, hashlib.sha256(written.read_bytes()).hexdigest())
