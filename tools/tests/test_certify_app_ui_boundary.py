"""The import boundary of freemocap-ui/src/certify-app, the UI folder that SkellyCam copies.

A file of the folder imports only another file of the folder, one of the five files
``@/components/ui-components/{ButtonSm,Callout,Checkbox,Modal,SubactionHeader}`` that re-export ``@skellycam/style``
(ADR-9KFC), or ``react``, ``react-dom`` or ``clsx``. Then the copy works in SkellyCam, which keeps the same five files,
with no other file of FreeMoCap.
"""

from __future__ import annotations

import re
from pathlib import Path, PurePosixPath

REPO_ROOT = Path(__file__).resolve().parents[2]
FOLDER = "freemocap-ui/src/certify-app"
STYLE = frozenset(f"@/components/ui-components/{n}" for n in ("ButtonSm", "Callout", "Checkbox", "Modal", "SubactionHeader"))
PACKAGES = frozenset({"react", "react-dom", "clsx"})
IMPORT = re.compile(r"""^\s*import\b[^'"]*['"]([^'"]+)['"]|^\s*export\b[^'"]*\bfrom\s*['"]([^'"]+)['"]""", re.M)


def folder_files() -> dict[str, str]:
    root = REPO_ROOT / FOLDER
    return {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8") for p in sorted(root.rglob("*")) if p.is_file()}


def boundary(files: dict[str, str]) -> list[str]:
    """The imports of the TS and TSX files of the folder that leave the boundary."""
    names = set(files) | {PurePosixPath(p).with_suffix("").as_posix() for p in files}
    errors = []
    for path, text in sorted(files.items()):
        if PurePosixPath(path).suffix not in {".ts", ".tsx"}:
            continue
        for match in IMPORT.finditer(text):
            spec = match.group(1) or match.group(2)
            if spec.startswith("."):
                target = PurePosixPath(path).parent.joinpath(spec).as_posix()
                parts: list[str] = []
                for part in target.split("/"):
                    if part == "..":
                        if not parts:
                            parts.append("..")
                        else:
                            parts.pop()
                    elif part != ".":
                        parts.append(part)
                if "/".join(parts) not in names:
                    errors.append(f"{path}: imports {spec}, which is not in the folder")
            elif spec not in STYLE and spec.split("/")[0] not in PACKAGES:
                errors.append(f"{path}: imports {spec}, which is outside the boundary")
    return errors


def test_the_folder_imports_only_itself_the_five_style_files_and_the_allowed_packages() -> None:
    files = folder_files()
    assert any(path.endswith(".tsx") for path in files)
    assert boundary(files) == []


def test_an_import_outside_the_boundary_fails() -> None:
    files = folder_files()
    files["Leak.tsx"] = (
        "import {useAppSelector} from '@/store';\n"
        "import {x} from '@freemocap/client';\n"
        "import IconButton from '@/components/ui-components/IconButton';\n"
        "import {y} from '../components/other';\n"
    )
    errors = boundary(files)
    assert len(errors) == 4, errors
    assert "imports @/store, which is outside" in errors[0]
    assert "imports ../components/other, which is not in the folder" in errors[3]
