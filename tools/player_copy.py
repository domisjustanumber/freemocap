#!/usr/bin/env python3
"""Keep the copy of the skellycam player in freemocap-ui equal to skellycam.

Usage::

    python tools/player_copy.py check         # the copy against its record and against ../skellycam
    python tools/player_copy.py pull [REF]    # take the player of ../skellycam at REF (default HEAD)

The folder ``freemocap-ui/src/player/`` is a copy of the folder ``skellycam-ui/src/player/`` of the
skellycam repository, at the same relative depth. Do not edit a file in it. A change goes to skellycam first. Then run ``pull``.

``pull`` reads only committed content, with ``git ls-tree`` and ``git cat-file``. It replaces the
copy and writes ``freemocap-ui/player-copy.toml``: the skellycam commit and the SHA-256 of the
copied tree. The tree hash covers each path and its bytes, with CRLF read as LF.

``check`` fails when the copy does not have the recorded hash, so a local edit fails. When the
skellycam checkout ``../skellycam`` exists, it also fails when the copy is not equal to the player
at the HEAD of that checkout. When the checkout is absent, it prints a note and skips that part.

Exit codes: 0 for a pass, 1 for a failure, 2 for a usage error. Standard library and the git CLI
only.
"""

from __future__ import annotations

import argparse
import hashlib
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

SOURCE = "skellycam-ui/src/player"  # the folder in the skellycam repository
COPY = "freemocap-ui/src/player"  # the folder in this repository
RECORD = "freemocap-ui/player-copy.toml"
GIT = shutil.which("git") or "git"


class CopyError(Exception):
    """A failure. The message tells what to do."""


def git(repo: Path, *args: str, stdin: bytes | None = None) -> bytes:
    out = subprocess.run([GIT, "-C", str(repo), *args], input=stdin, capture_output=True, check=False)  # noqa: S603
    if out.returncode != 0:
        raise CopyError(f"git {' '.join(args)} in {repo.name}: {out.stderr.decode(errors='replace').strip()}")
    return out.stdout


def committed(repo: Path, ref: str) -> tuple[str, dict[str, bytes]]:
    """The full commit SHA of ``ref`` and the files of SOURCE at it, by path relative to SOURCE."""
    sha = git(repo, "rev-parse", "--verify", f"{ref}^{{commit}}").decode().strip()
    rows = [r for r in git(repo, "ls-tree", "-r", "-z", sha, "--", SOURCE).split(b"\0") if r]
    if not rows:
        raise CopyError(f"{repo.name} has no {SOURCE}/ at {sha[:12]}")
    paths, blobs = [], []
    for row in rows:
        meta, path = row.split(b"\t", 1)
        paths.append(path.decode()[len(SOURCE) + 1 :])
        blobs.append(meta.split()[2])
    out = git(repo, "cat-file", "--batch", stdin=b"\n".join(blobs) + b"\n")
    files, at = {}, 0
    for path in paths:
        header_end = out.index(b"\n", at)
        size = int(out[at:header_end].split()[2])
        files[path] = out[header_end + 1 : header_end + 1 + size].replace(b"\r\n", b"\n")
        at = header_end + 1 + size + 1
    return sha, files


def local(root: Path) -> dict[str, bytes]:
    folder = root / COPY
    return {
        p.relative_to(folder).as_posix(): p.read_bytes().replace(b"\r\n", b"\n")
        for p in sorted(folder.rglob("*"))
        if p.is_file()
    }


def tree_hash(files: dict[str, bytes]) -> str:
    whole = hashlib.sha256()
    for path in sorted(files):
        whole.update(f"{path}\0{hashlib.sha256(files[path]).hexdigest()}\n".encode())
    return whole.hexdigest()


def differences(copy: dict[str, bytes], source: dict[str, bytes]) -> list[str]:
    return [p for p in sorted(set(copy) | set(source)) if copy.get(p) != source.get(p)]


def pull(root: Path, source_repo: Path, ref: str = "HEAD") -> list[str]:
    sha, files = committed(source_repo, ref)
    folder = root / COPY
    if folder.exists():
        shutil.rmtree(folder)
    for path, data in files.items():
        target = folder / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
    (root / RECORD).write_text(
        "# Written by tools/player_copy.py pull. Do not edit it.\n"
        f'commit = "{sha}"\ntree_sha256 = "{tree_hash(files)}"\n',
        encoding="utf-8",
        newline="\n",
    )
    return [f"player: copied {len(files)} files of {SOURCE}/ at {sha[:12]} into {COPY}/"]


def check(root: Path, source_repo: Path) -> tuple[list[str], list[str]]:
    """The errors and the notes."""
    record_path = root / RECORD
    if not record_path.is_file():
        return [f"player: no {RECORD}; run: uv run python tools/player_copy.py pull"], []
    record = tomllib.loads(record_path.read_text(encoding="utf-8"))
    copy = local(root)
    errors: list[str] = []
    if tree_hash(copy) != record.get("tree_sha256"):
        errors.append(
            f"player: {COPY}/ is not the recorded copy of skellycam {str(record.get('commit'))[:12]}."
            " Do not edit the copy: change skellycam first, then run: uv run python tools/player_copy.py pull"
        )
    if not (source_repo / ".git").exists():
        return errors, [f"player: no skellycam checkout at ../{source_repo.name}; the comparison with skellycam is skipped"]
    sha, source = committed(source_repo, "HEAD")
    changed = differences(copy, source)
    if changed:
        errors.append(
            f"player: {COPY}/ is not equal to {SOURCE}/ at the HEAD {sha[:12]} of ../{source_repo.name}:"
            f" {', '.join(changed)}. Run: uv run python tools/player_copy.py pull"
        )
    return errors, []


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="player_copy.py", description=__doc__.split("\n\n")[0])
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("check")
    commands.add_parser("pull").add_argument("ref", nargs="?", default="HEAD")
    try:
        args = parser.parse_args(argv[1:])
    except SystemExit as error:
        return 2 if error.code else 0
    root = Path(__file__).resolve().parents[1]
    source_repo = root.parent / "skellycam"
    try:
        if args.command == "pull":
            print("\n".join(pull(root, source_repo, args.ref)))
            return 0
        errors, notes = check(root, source_repo)
        print("\n".join(errors + notes) or "player: the copy is equal to its record and to skellycam")
        return 1 if errors else 0
    except CopyError as error:
        print(error)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
