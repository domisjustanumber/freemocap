"""tools/setup_from_source.py: the skellycam folder at the pinned commit, and never a change to the work of a person."""
import subprocess
from pathlib import Path

import pytest

import setup_from_source as tool


def _git(folder: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(folder), "-c", "user.name=t", "-c", "user.email=t@example.invalid", *args],
                          check=True, capture_output=True, text=True).stdout.strip()


@pytest.fixture
def origin(tmp_path) -> tuple[str, list[str]]:
    """A repository with two commits, as the address of skellycam."""
    folder = tmp_path / "origin"
    folder.mkdir()
    _git(folder, "init", "--quiet")
    commits = []
    for text in ("one", "two"):
        (folder / "file.txt").write_text(text, encoding="utf-8")
        _git(folder, "add", "file.txt")
        _git(folder, "commit", "--quiet", "-m", text)
        commits.append(_git(folder, "rev-parse", "HEAD"))
    return folder.as_uri(), commits


def test_the_pin_comes_from_the_lock_file():
    lock = '[[package]]\nname = "skellycam"\nsource = { git = "https://example.invalid/skellycam?branch=dom%2Fx#abc123" }\n'
    assert tool.skellycam_pin(lock) == ("https://example.invalid/skellycam", "abc123")
    with pytest.raises(SystemExit, match="development checkout"):
        tool.skellycam_pin('[[package]]\nname = "skellycam"\nsource = { editable = "../skellycam" }\n')


def test_the_vc_runtime_check_needs_both_dlls(tmp_path):
    assert tool.vc_runtime_missing(tmp_path)
    (tmp_path / "msvcp140.dll").touch()
    assert tool.vc_runtime_missing(tmp_path)
    (tmp_path / "vcruntime140.dll").touch()
    assert not tool.vc_runtime_missing(tmp_path)


def test_a_first_run_and_an_update_give_the_pinned_commit(tmp_path, origin):
    address, (first, second) = origin
    folder = tmp_path / "skellycam"
    for commit in (first, first, second):
        tool.put_skellycam(folder, address, commit)
        assert _git(folder, "rev-parse", "HEAD") == commit
    assert (folder / "file.txt").read_text(encoding="utf-8") == "two"


def test_a_first_download_that_stopped_goes_on(tmp_path, origin):
    address, (first, _) = origin
    folder = tmp_path / "skellycam"
    with pytest.raises(subprocess.CalledProcessError):
        tool.put_skellycam(folder, (tmp_path / "gone").as_uri(), first)
    tool.put_skellycam(folder, address, first)
    assert _git(folder, "rev-parse", "HEAD") == first


def test_the_work_of_a_person_is_never_touched(tmp_path, origin):
    address, (first, second) = origin
    folder = tmp_path / "skellycam"
    tool.put_skellycam(folder, address, first)
    (folder / "file.txt").write_text("mine", encoding="utf-8")
    with pytest.raises(SystemExit, match="holds changes"):
        tool.put_skellycam(folder, address, second)
    assert (folder / "file.txt").read_text(encoding="utf-8") == "mine"
    _git(folder, "checkout", "--quiet", "--", "file.txt")
    _git(folder, "switch", "--quiet", "-c", "work")
    with pytest.raises(SystemExit, match="on a branch"):
        tool.put_skellycam(folder, address, second)
    other = tmp_path / "other"
    other.mkdir()
    with pytest.raises(SystemExit, match="not a git clone"):
        tool.put_skellycam(other, address, first)
    assert list(other.iterdir()) == []
