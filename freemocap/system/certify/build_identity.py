"""freemocap's build identity in its certify reports (ADR-NAN5): its commit and tree state, the items of
`package.dependencies` (report format 1.11.0, 3.2) and the `app` block of the report file. The shared report file
builder of `freemocap/certify_app/report_file.py` takes the `app` block as an app value (`freemocap/certify_values.py`).
"""
import importlib.metadata
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import cache
from pathlib import Path

import freemocap
from freemocap.build_info import BUILD_GIT_SHA, BUILD_TREE_MODIFIED
from freemocap.system.certify import source_tree

COMMIT = re.compile(r"^[0-9a-f]{40}$")
# The siblings whose code a certify run of freemocap loads (report format 1.11.0, 3.2 `dependencies`); the Blender
# add-on runs in Blender only for the export of the level full. freemocap-stream is in this repository.
SIBLINGS = ("skellycam", "skellyforge", "skellylogs", "skellytracker")
FULL_SIBLINGS = (*SIBLINGS, "freemocap_blender_addon")
PROVED = ("git", "record", "manifest")  # the values of `tree_check` that prove a `false` in this run (format 7.1)


@cache
def source_read() -> tuple[str | None, bool | None, str | None, str]:
    """(commit, tree_modified, tree_rule, tree_read) of freemocap (ADR-NAN5): the values CI wrote in `build_info.py`
    (`build-file`, no rule); else, when frozen or with no `.git` beside the package folder, no values (`build-file`);
    else `source_tree.read()` of the checkout, the shared tree rule of `certify-tree-rule.toml`. Read once."""
    if COMMIT.match(BUILD_GIT_SHA):
        return BUILD_GIT_SHA, BUILD_TREE_MODIFIED, None, "build-file"
    root = Path(freemocap.__file__).resolve().parents[1]
    if getattr(sys, "frozen", False) or not (root / ".git").exists():
        return None, None, None, "build-file"
    return source_tree.read(root)


def tree_check(modified: bool | None, tree_read: str) -> str:
    """`package.tree_check` (report format 1.11.0, 3.2): `git` for a read under the tree rule, `build-file` for a value
    that only the build wrote, else `none`. An installed or frozen build has no check at run time yet."""
    if tree_read == "git":
        return "git"
    return "build-file" if tree_read == "build-file" and modified is not None else "none"


def _semver(version: str) -> str:
    """The SemVer form of a distribution version: `2.0.0a6` gives `2.0.0-a.6`. Any other form stays as it is."""
    match = re.fullmatch(r"(\d+\.\d+\.\d+)(?:[.-]?(a|b|rc|dev)\.?(\d+))?", version)
    return version if match is None or match[2] is None else f"{match[1]}-{match[2]}.{match[3]}"


def _dependency(name: str) -> dict:
    """One item of `package.dependencies`: git under the tree rule of the sibling when it is an editable checkout, else
    no commit and no check."""
    item = {"name": name, "version": None, "commit": None, "tree_modified": None, "tree_check": "none"}
    try:
        distribution = importlib.metadata.distribution(name)
        item["version"] = _semver(distribution.version)
        direct = json.loads(distribution.read_text("direct_url.json") or "{}")
    except (importlib.metadata.PackageNotFoundError, ValueError):
        return item
    if getattr(sys, "frozen", False) or not (direct.get("dir_info") or {}).get("editable") \
            or not str(direct.get("url", "")).startswith("file:"):
        return item
    try:
        root = Path.from_uri(direct["url"])
    except ValueError:
        return item
    item["commit"], item["tree_modified"], _, tree_read = source_tree.read(root)
    item["tree_check"] = tree_check(item["tree_modified"], tree_read)
    return item


@cache
def dependencies(names: tuple[str, ...] = SIBLINGS) -> list[dict]:
    """`package.dependencies` of freemocap: one item for each sibling, read at the same time. Read once."""
    with ThreadPoolExecutor(max_workers=len(names)) as pool:
        return list(pool.map(_dependency, names))


def source_identity() -> tuple[str | None, bool | None]:
    """(commit, tree_modified) of `source_read()`."""
    return source_read()[:2]


@cache
def app_block() -> dict:
    """`app` of the report file: freemocap's version and its commit from `source_identity()`."""
    return {"name": "freemocap", "version": freemocap.__version__, "commit": source_identity()[0]}
