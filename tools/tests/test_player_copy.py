"""Tests of tools/player_copy.py, with a temporary git repository as the skellycam checkout.

The first test runs the real ``check`` on this repository, so ``uv run pytest tools/tests`` enforces the copy.
"""

from __future__ import annotations

import subprocess
from pathlib import Path

import player_copy as pc
import pytest

REPO_ROOT = Path(pc.__file__).resolve().parents[1]


def run_git(repo: Path, *args: str) -> None:
    subprocess.run([pc.GIT, "-C", str(repo), *args], check=True, capture_output=True)  # noqa: S603


def commit_file(repo: Path, path: str, text: str) -> None:
    target = repo / pc.SOURCE / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(text.encode())
    run_git(repo, "add", "-A")
    run_git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", path)


@pytest.fixture
def layout(tmp_path: Path) -> tuple[Path, Path]:
    root, fake = tmp_path / "freemocap", tmp_path / "skellycam"
    (root / "freemocap-ui").mkdir(parents=True)
    fake.mkdir()
    run_git(fake, "init", "-q")
    run_git(fake, "config", "core.autocrlf", "false")
    commit_file(fake, "index.ts", "export {};\n")
    commit_file(fake, "tests/unit/a.test.ts", "line\r\n")
    return root, fake


def test_the_copy_of_this_repository_is_equal_to_its_record_and_to_skellycam() -> None:
    errors, notes = pc.check(REPO_ROOT, REPO_ROOT.parent / "skellycam")
    assert errors == [], "\n".join(errors)
    print("\n".join(notes))


def test_pull_copies_only_committed_content_and_check_passes(layout: tuple[Path, Path]) -> None:
    root, fake = layout
    (fake / pc.SOURCE / "index.ts").write_text("uncommitted\n")
    (fake / pc.SOURCE / "new.ts").write_text("uncommitted\n")
    pc.pull(root, fake)
    copy = root / pc.COPY
    assert sorted(p.relative_to(copy).as_posix() for p in copy.rglob("*") if p.is_file()) == [
        "index.ts",
        "tests/unit/a.test.ts",
    ]
    assert (copy / "index.ts").read_bytes() == b"export {};\n"
    assert (copy / "tests/unit/a.test.ts").read_bytes() == b"line\n"
    run_git(fake, "checkout", "--", ".")
    (fake / pc.SOURCE / "new.ts").unlink()
    assert pc.check(root, fake) == ([], [])


def test_a_local_edit_fails(layout: tuple[Path, Path]) -> None:
    root, fake = layout
    pc.pull(root, fake)
    (root / pc.COPY / "index.ts").write_text("export const x = 1;\n")
    errors, _ = pc.check(root, fake)
    assert any("not the recorded copy" in e for e in errors)


def test_a_new_commit_in_skellycam_fails(layout: tuple[Path, Path]) -> None:
    root, fake = layout
    pc.pull(root, fake)
    commit_file(fake, "index.ts", "export const y = 2;\n")
    errors, _ = pc.check(root, fake)
    assert len(errors) == 1
    assert "index.ts" in errors[0]
    assert "player_copy.py pull" in errors[0]


def test_an_absent_checkout_passes_with_a_note(layout: tuple[Path, Path], tmp_path: Path) -> None:
    root, fake = layout
    pc.pull(root, fake)
    errors, notes = pc.check(root, tmp_path / "absent")
    assert errors == []
    assert len(notes) == 1
    assert "skipped" in notes[0]
