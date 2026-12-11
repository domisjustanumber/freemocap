#!/usr/bin/env python3
"""Copy the shared UI style of freemocap-ui into skellycam-ui, and check the copy (decisions Q17, Q29).

Usage::

    python tools/style_copy.py check          # the copy in ../skellycam against HEAD of this repository
    python tools/style_copy.py push [REF]     # write the shared files at REF (default HEAD) into ../skellycam

FreeMoCap holds the source of the shared style: the token and component CSS, the shared React
components, the icons and the linter configs (``SHARED``). SkellyCam holds a copy. Do not edit the
copy in SkellyCam. A change goes to FreeMoCap first. Then run ``push`` and commit the result in
SkellyCam. This is the other direction of ``tools/player_copy.py``.

``push`` reads only committed content, with ``git ls-tree`` and ``git cat-file``. It writes each
shared file into the working tree of ``../skellycam`` and writes ``skellycam-ui/style-copy.toml``
there: the FreeMoCap commit, the copied paths and the SHA-256 of the copied tree. The tree hash
covers each path and its bytes, with CRLF read as LF. ``tools/check_ui_style.py`` of SkellyCam
reads that record (``copy_record`` in ``kit.toml``), so a local edit of the copy fails there.

``push`` also checks the import boundary: a copied TS or TSX file imports only another copied file
or a package of ``PACKAGES``. Then the copy works in SkellyCam with no other file of FreeMoCap.

``check`` fails when the copy in ``../skellycam`` is not equal to the shared files at HEAD. When the
checkout is absent, it prints a note and passes, as ``player_copy.py check`` does.

Exit codes: 0 for a pass, 1 for a failure, 2 for a usage error. Standard library and the git CLI
only.
"""

from __future__ import annotations

import argparse
import hashlib
import re
import shutil
import subprocess
import sys
from pathlib import Path, PurePosixPath

# (source path or folder in this repository, the same in skellycam). A folder ends with "/".
SHARED: tuple[tuple[str, str], ...] = (
    ("freemocap-ui/src/styles/color.css", "skellycam-ui/src/styles/color.css"),
    ("freemocap-ui/src/styles/utilities.css", "skellycam-ui/src/styles/utilities.css"),
    ("freemocap-ui/src/styles/animation.css", "skellycam-ui/src/styles/animation.css"),
    ("freemocap-ui/src/styles/reset.css", "skellycam-ui/src/styles/reset.css"),
    ("freemocap-ui/src/styles/components.css", "skellycam-ui/src/styles/components.css"),
    ("freemocap-ui/src/styles/button-sm.css", "skellycam-ui/src/styles/button-sm.css"),
    ("freemocap-ui/src/styles/icons.css", "skellycam-ui/src/styles/icons.css"),
    ("freemocap-ui/src/styles/tooltips.css", "skellycam-ui/src/styles/tooltips.css"),
    ("freemocap-ui/src/styles/toggle.css", "skellycam-ui/src/styles/toggle.css"),
    ("freemocap-ui/src/styles/checkbox.css", "skellycam-ui/src/styles/checkbox.css"),
    ("freemocap-ui/src/assets/icons/", "skellycam-ui/src/assets/icons/"),
    # font.css is not shared yet: it imports @fontsource-variable/jetbrains-mono, which SkellyCam does not
    # install. SkellyCam's own font.css names the same faces, so --font-mono falls back to a system face.
    # The shared components. SettingsModal uses the store of FreeMoCap and is not shared.
    *(
        (f"freemocap-ui/src/components/ui-components/{name}", f"skellycam-ui/src/components/ui-components/{name}")
        for name in (
            "ButtonSm.tsx", "IconButton.tsx", "Tooltip.tsx", "Modal.tsx", "Callout.tsx", "Checkbox.tsx", "ToggleComponent.tsx", "ToggleButtonComponent.tsx",
            "SegmentedControl.tsx", "ValueSelector.tsx", "NameDropdownSelector.tsx", "TextSelector.tsx",
            "DropdownButton.tsx", "SubactionHeader.tsx", "ButtonCard.tsx", "TooltipSurface.tsx", "PromptTooltip.tsx",
            "ModalWindowControls.tsx", "PanelResizeHandles.tsx", "modal-window.css", "states.ts", "ui-component-types.ts",
        )
    ),
    # The linter configs travel with the style (decision Q28).
    ("freemocap-ui/stylelint.config.mjs", "skellycam-ui/stylelint.config.mjs"),
    ("freemocap-ui/eslint.ui-style.mjs", "skellycam-ui/eslint.ui-style.mjs"),
)
PACKAGES = frozenset({"react", "react-dom", "clsx"})
TARGET = Path("../skellycam")
RECORD = "skellycam-ui/style-copy.toml"
IMPORT = re.compile(r"""^\s*import\b[^'"]*['"]([^'"]+)['"]|^\s*export\b[^'"]*\bfrom\s*['"]([^'"]+)['"]""", re.M)
ALIAS = ("@/", "freemocap-ui/src/")  # the "@/" alias of vite.config.ts
GIT = shutil.which("git") or "git"


class CopyError(Exception):
    """A failure. The message tells what to do."""


def git(repo: Path, *args: str, stdin: bytes | None = None) -> bytes:
    out = subprocess.run([GIT, "-C", str(repo), *args], input=stdin, capture_output=True, check=False)  # noqa: S603
    if out.returncode != 0:
        raise CopyError(f"git {' '.join(args)} in {repo.name}: {out.stderr.decode(errors='replace').strip()}")
    return out.stdout


def committed(repo: Path, ref: str) -> tuple[str, dict[str, bytes]]:
    """The full commit SHA of ``ref`` and the shared files at it, by their path in skellycam."""
    sha = git(repo, "rev-parse", "--verify", f"{ref}^{{commit}}").decode().strip()
    sources = [s for s, _ in SHARED]
    rows = [r for r in git(repo, "ls-tree", "-r", "-z", sha, "--", *sources).split(b"\0") if r]
    by_source = {}
    for row in rows:
        meta, path = row.split(b"\t", 1)
        by_source[path.decode()] = meta.split()[2]
    missing = [s for s in sources if not any(p == s or (s.endswith("/") and p.startswith(s)) for p in by_source)]
    if missing:
        raise CopyError(f"{repo.name} at {sha[:12]} has no {', '.join(missing)}; change SHARED or add the file")
    paths = sorted(by_source)
    out = git(repo, "cat-file", "--batch", stdin=b"\n".join(by_source[p] for p in paths) + b"\n")
    files, at = {}, 0
    for path in paths:
        header_end = out.index(b"\n", at)
        size = int(out[at:header_end].split()[2])
        files[destination(path)] = out[header_end + 1 : header_end + 1 + size].replace(b"\r\n", b"\n")
        at = header_end + 1 + size + 1
    return sha, files


def destination(source: str) -> str:
    for src, dst in SHARED:
        if source == src:
            return dst
        if src.endswith("/") and source.startswith(src):
            return dst + source[len(src) :]
    raise CopyError(f"{source} is not in SHARED")


def boundary(files: dict[str, bytes]) -> list[str]:
    """The imports of copied TS and TSX files that leave the copy."""
    copied = {PurePosixPath(p).with_suffix("").as_posix() for p in files} | set(files)
    errors = []
    for path, data in sorted(files.items()):
        if PurePosixPath(path).suffix not in {".ts", ".tsx"}:
            continue
        for match in IMPORT.finditer(data.decode("utf-8", errors="replace")):
            spec = match.group(1) or match.group(2)
            if spec.startswith("."):
                target = PurePosixPath(path).parent.joinpath(spec)
                parts: list[str] = []
                for part in target.parts:
                    if part == "..":
                        parts.pop()
                    elif part != ".":
                        parts.append(part)
                resolved = "/".join(parts)
            elif spec.startswith(ALIAS[0]):
                resolved = destination_of_alias(spec)
            else:
                name = "/".join(spec.split("/")[:2]) if spec.startswith("@") else spec.split("/")[0]
                if name not in PACKAGES:
                    errors.append(f"{path}: imports the package {spec}; add it to PACKAGES or remove the import")
                continue
            if resolved not in copied and PurePosixPath(resolved).with_suffix("").as_posix() not in copied:
                errors.append(f"{path}: imports {spec}, which is not in the copy; add it to SHARED or remove the import")
    return errors


def destination_of_alias(spec: str) -> str:
    source = ALIAS[1] + spec[len(ALIAS[0]) :]
    for src, dst in SHARED:
        if source == PurePosixPath(src).with_suffix("").as_posix() or source == src:
            return PurePosixPath(dst).with_suffix("").as_posix()
    return "skellycam-ui/src/" + spec[len(ALIAS[0]) :]


def tree_hash(files: dict[str, bytes]) -> str:
    """The same hash as ``tree_hash`` of ``tools/check_ui_style.py``."""
    whole = hashlib.sha256()
    for path in sorted(files):
        whole.update(f"{path}\0{hashlib.sha256(files[path]).hexdigest()}\n".encode())
    return whole.hexdigest()


def push(root: Path, target: Path, ref: str = "HEAD") -> list[str]:
    if not (target / ".git").exists():
        raise CopyError(f"no skellycam checkout at {target}")
    sha, files = committed(root, ref)
    errors = boundary(files)
    if errors:
        raise CopyError("\n".join(errors))
    for path, data in files.items():
        out = target / path
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(data)
    listed = "".join(f'  "{p}",\n' for p in sorted(files))
    (target / RECORD).write_text(
        "# Written by tools/style_copy.py push of the freemocap repository. Do not edit it.\n"
        f'commit = "{sha}"\ntree_sha256 = "{tree_hash(files)}"\nfiles = [\n{listed}]\n',
        encoding="utf-8",
        newline="\n",
    )
    return [f"style: wrote {len(files)} shared files of freemocap {sha[:12]} into {target}; commit them in skellycam"]


def check(root: Path, target: Path) -> tuple[list[str], list[str]]:
    """The errors and the notes."""
    sha, files = committed(root, "HEAD")
    errors = boundary(files)
    if not (target / ".git").exists():
        return errors, [f"style: no skellycam checkout at {target}; the copy is not compared"]
    for path, data in sorted(files.items()):
        out = target / path
        have = out.read_bytes().replace(b"\r\n", b"\n") if out.is_file() else None
        if have != data:
            errors.append(f"style: {path} in skellycam is not the shared file at freemocap {sha[:12]}; run push")
    return errors, []


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n", 1)[0])
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check")
    push_parser = sub.add_parser("push")
    push_parser.add_argument("ref", nargs="?", default="HEAD")
    parser.add_argument("--target", type=Path, default=TARGET, help="the skellycam checkout")
    args = parser.parse_args(argv)
    root = Path(git(Path.cwd(), "rev-parse", "--show-toplevel").decode().strip())
    target = args.target if args.target.is_absolute() else (root / args.target).resolve()
    try:
        if args.command == "push":
            for line in push(root, target, args.ref):
                print(line)
            return 0
        errors, notes = check(root, target)
    except CopyError as error:
        print(error, file=sys.stderr)
        return 1
    for note in notes:
        print(note)
    for error in errors:
        print(error, file=sys.stderr)
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
