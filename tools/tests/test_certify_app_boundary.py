"""The import boundary of freemocap/certify_app, the server folder that SkellyCam copies.

A module of the folder imports another module of the folder with a relative import, a module of the standard library,
or a package of ``ALLOWED``. Then the copy works in SkellyCam, which has these packages too. All else (skellytracker,
the EP code, the modules of freemocap, ``requests``) comes in through the app values (``certify_app/app.py``).
The check reads the source with ``ast`` and imports nothing.
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
FOLDER = REPO_ROOT / "freemocap" / "certify_app"
ALLOWED = frozenset({"fastapi", "pydantic", "httpx", "psutil", "skellycam"})


def boundary(name: str, source: str) -> list[str]:
    """One line for each import of ``source`` (the module ``name``) that goes out of the folder."""
    errors = []
    for node in ast.walk(ast.parse(source, name)):
        if isinstance(node, ast.Import):
            modules = [alias.name for alias in node.names]
        elif isinstance(node, ast.ImportFrom):
            modules = [] if node.level else [node.module or ""]
        else:
            continue
        for module in modules:
            top = module.split(".")[0]
            if top not in sys.stdlib_module_names and top not in ALLOWED:
                errors.append(f"{name}:{node.lineno} imports {module}, which is not in the copy")
    return errors


def test_the_folder_imports_only_itself_the_standard_library_and_the_allowed_packages() -> None:
    paths = sorted(FOLDER.glob("*.py"))
    assert len(paths) > 5
    assert [error for path in paths for error in boundary(path.name, path.read_text(encoding="utf-8"))] == []


def test_an_import_of_freemocap_or_skellytracker_fails() -> None:
    source = "import json\nfrom . import app\nimport skellytracker\nfrom freemocap.system import paths\nimport requests\n"
    assert boundary("leak.py", source) == ["leak.py:3 imports skellytracker, which is not in the copy",
                                           "leak.py:4 imports freemocap.system, which is not in the copy",
                                           "leak.py:5 imports requests, which is not in the copy"]
