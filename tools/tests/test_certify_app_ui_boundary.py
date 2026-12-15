"""The import boundary of freemocap-ui/src/certify-app, the UI folder that SkellyCam copies.

A file of the folder imports only another file of the folder, a shared style file of ``tools/style_copy.py``
(``SHARED``) or a package of its ``PACKAGES`` (react, react-dom, clsx). Then the copy works in SkellyCam with the
style copy and no other file of FreeMoCap. The check is ``boundary()`` of ``tools/style_copy.py``.
"""

from __future__ import annotations

from pathlib import Path

import style_copy as sc

REPO_ROOT = Path(sc.__file__).resolve().parents[1]
FOLDER = "freemocap-ui/src/certify-app/"
COPY = "skellycam-ui/src/certify-app/"


def working_tree_files() -> dict[str, bytes]:
    """The shared style files and the folder, by their path in skellycam, as the working tree has them."""
    files = {}
    for src, dst in sc.SHARED:
        source = REPO_ROOT / src
        paths = sorted(p for p in source.rglob("*") if p.is_file()) if src.endswith("/") else [source]
        for path in paths:
            files[dst + path.relative_to(source).as_posix() if src.endswith("/") else dst] = path.read_bytes()
    folder = REPO_ROOT / FOLDER
    for path in sorted(p for p in folder.rglob("*") if p.is_file()):
        files[COPY + path.relative_to(folder).as_posix()] = path.read_bytes()
    return files


def test_the_folder_imports_only_itself_the_shared_style_and_the_allowed_packages() -> None:
    files = working_tree_files()
    assert any(path.startswith(COPY) and path.endswith(".tsx") for path in files)
    assert sc.boundary(files) == []


def test_an_import_of_the_app_store_fails() -> None:
    files = working_tree_files()
    files[COPY + "Leak.tsx"] = b"import {useAppSelector} from '@/store';\nimport {x} from '@freemocap/client';\n"
    errors = sc.boundary(files)
    assert len(errors) == 2, errors
    assert "imports @/store, which is not in the copy" in errors[0]
    assert "imports the package @freemocap/client" in errors[1]
