"""The shared tree rule of certify and the git read of a source checkout (ADR-NAN5, ADR-S7CX, ADR-BW3J).

The rule file (skellycertify ADR-BDJ3, report format 1.11.0, 3.2): a commit with no rule file gives `tree_modified`
None with the word `no-rule`, also when the tree has a rule file. A commit that holds a rule file and a tree that lost
it give True. `tree_rule` is the sha256 of the rule file of the commit.

Each case of `certify-tree-rule-cases.toml` goes through `source_tree.judge`. The git tests use a temporary repository
with a clean git configuration and this repository's rule file. No test reads git in the real work tree.
"""

import hashlib
import os
import shutil
import subprocess
import sys
import time
import tomllib
from pathlib import Path

import pytest

from freemocap.system.certify import source_tree

REPO = Path(__file__).resolve().parents[2]
CASES = tomllib.loads((REPO / "certify-tree-rule-cases.toml").read_text(encoding="utf-8"))
RULE = tomllib.loads((REPO / "certify-tree-rule.toml").read_text(encoding="utf-8"))
RULE_SHA = hashlib.sha256((REPO / "certify-tree-rule.toml").read_bytes()).hexdigest()
needs_git = pytest.mark.skipif(shutil.which("git") is None, reason="needs git")


def case_inputs(case: dict) -> tuple:
    """(listing, changes, ignored, rule) of a case, in the form of the git output. A case uses the `[repo]` table of
    the cases file, with its own `repo` keys."""
    listing = "".join(record + "\0" for record in case.get("listing", []))
    raw, numstat = [], []
    for change in case.get("changes", []):
        old_mode, new_mode = change.get("modes", ["100644", "100644"])
        old_id, new_id = ("1" * 40, "1" * 40) if change.get("same_id", False) else ("1" * 40, "0" * 40)
        raw.append(f":{old_mode} {new_mode} {old_id} {new_id} {change['status']}\0{change['path']}\0")
        if "numstat" in change:
            numstat.append(f"{change['numstat']}\t{change['path']}\0")
    ignored = "".join(path + "\0" for path in case.get("ignored", []))
    rule = None if case.get("rule", True) is False else {"shared": RULE["shared"],
                                                         "repo": {**CASES["repo"], **case.get("repo", {})}}
    return listing, "".join(raw + numstat), ignored, rule


@pytest.mark.parametrize("case", CASES["case"], ids=[f"{i}-{c['name']}" for i, c in enumerate(CASES["case"])])
def test_each_shared_case(case, monkeypatch, tmp_path):
    if case.get("rule") == "not-in-commit":
        # `read` decides it before `judge`: call 1 gives a commit and the read of the commit finds no rule file. A
        # rule file in the tree changes nothing. `"no-rule"` of the cases file is `None` with the word `no-rule`.
        answers = iter(["\n" + "a" * 40 + "\n", ""])
        monkeypatch.setattr(source_tree, "_call", lambda root, args, deadline, raw=False: next(answers))
        shutil.copyfile(REPO / "certify-tree-rule.toml", tmp_path / "certify-tree-rule.toml")
        _, modified, _, word = source_tree.read(tmp_path)
        assert ("no-rule" if (modified, word) == (None, "no-rule") else modified) == case["expected"]
        return
    assert source_tree.judge(*case_inputs(case)) is case["expected"]


def test_the_rule_file_of_this_repository_is_valid_and_holds_the_kit_block():
    text = (REPO / "certify-tree-rule.toml").read_text(encoding="utf-8")
    assert text.startswith("# kit:certify-tree-rule\n") and "\n# /kit\n" in text
    rule = source_tree.load_rule(REPO)
    assert rule is not None and (rule["shared"]["version"], rule["repo"]["version"]) == (2, 2)
    assert CASES["version"] == 3 and len({case["name"] for case in CASES["case"]}) == 43


@pytest.mark.parametrize("path, expected", [
    ("uv.lock", True), ("freemocap-ui/package-lock.json", True), ("pyproject.toml", True), (".python-version", True),
    ("packages/freemocap-client/contracts/openapi.json", True), ("benchmarks/results/a.json", False),
    ("benchmarks/camera-runs/run-4/summary.csv", False), ("current-work-plans/a.md", False),
    ("current-work-plans/02-pipeline/plan.json", False), ("experiments/lab/a.py", True), ("freemocap/AGENTS.md", True), ("freemocap-docs/package-lock.json", False),
    ("decisions/a.md", False), ("freemocap/decisions/a.md", False), ("freemocap-ui/decisions/a.md", False),
    ("research/a.md", False), ("plans/a.md", False), (".github/workflows/a.yml", False), ("README.md", False)])
def test_this_repositorys_table_classes(path, expected):
    """The classes of the `[repo]` table of this repository for a changed tracked file."""
    rule = {"shared": RULE["shared"], "repo": RULE["repo"]}
    assert source_tree.judge("", f":100644 100644 {'1' * 40} {'0' * 40} M\0{path}\0" + f"1\t0\t{path}\0", "", rule) \
        is expected


@pytest.mark.parametrize("path, expected", [
    ("freemocap/x.pyd", True), ("shared/x.json", True), ("tools/x.py", True), ("freemocap/__pycache__/a.pyc", False),
    ("freemocap/run.log", False), ("freemocap-ui/node_modules/p/i.js", False), ("freemocap-ui/dist/index.html", False),
    ("freemocap-ui/release/a.exe", False), ("packages/freemocap-client/dist/a.js", False),
    ("packages/freemocap-client/.test-artifacts/a.json", False), ("freemocap-ui/src/local.ts", True)])
def test_this_repositorys_ignored_files_in_code(path, expected):
    rule = {"shared": RULE["shared"], "repo": RULE["repo"]}
    assert source_tree.judge("", "", path + "\0", rule) is expected


# ---------------------------------------------------------------------------
# Real git in a temporary repository
# ---------------------------------------------------------------------------

GITIGNORE = "__pycache__/\n*.py[cod]\n*.pyd\n*.log\nnode_modules/\ndist/\n"


@pytest.fixture
def clean_git(monkeypatch, tmp_path):
    """No `GIT_` variable of the caller, no system configuration and an empty global configuration."""
    for name in list(os.environ):
        if name.upper().startswith("GIT_"):
            monkeypatch.delenv(name)
    (tmp_path / "global.gitconfig").write_bytes(b"")
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("GIT_CONFIG_NOSYSTEM", "1")
    monkeypatch.setenv("GIT_CONFIG_GLOBAL", str(tmp_path / "global.gitconfig"))
    return tmp_path


def git(root, *args):
    env = dict(os.environ, GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t")
    result = subprocess.run(["git", *args], cwd=root, env=env, capture_output=True, check=False)
    assert result.returncode == 0, result.stderr.decode(errors="replace")
    return result.stdout.decode().strip()


def write(root, files: dict):
    for name, content in files.items():
        path = Path(root) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content if isinstance(content, bytes) else content.encode())


def make_repo(root) -> str:
    """A source root in the layout of this repository, with its rule file and one commit. Returns the commit."""
    write(root, {"freemocap/__init__.py": "", "freemocap/a.py": "a = 1\n", "freemocap/x.bin": b"\x00\x01\x02",
                 "freemocap-ui/package-lock.json": "{}\n", "freemocap-ui/src/a.ts": "a\n",
                 "freemocap-docs/package-lock.json": "{}\n", "decisions/a.md": "a\n", "README.md": "r\n",
                 "uv.lock": "u\n", ".gitignore": GITIGNORE})
    shutil.copyfile(REPO / "certify-tree-rule.toml", Path(root) / "certify-tree-rule.toml")
    git(root, "init", "-q")
    git(root, "config", "core.autocrlf", "false")
    git(root, "add", "-A")
    git(root, "commit", "-q", "-m", "a")
    return git(root, "rev-parse", "HEAD")


@pytest.fixture
def repo(clean_git):
    root = clean_git / "src"
    root.mkdir()
    return root, make_repo(root)


def restore(root):
    git(root, "reset", "-q", "--hard")
    git(root, "clean", "-q", "-fdx")


@needs_git
def test_a_clean_clone_gives_its_commit_and_not_modified(repo, clean_git):
    root, head = repo
    assert source_tree.read(root) == (head, False, RULE_SHA, "git")
    git(clean_git, "clone", "-q", root.as_uri(), "clone")
    assert source_tree.read(clean_git / "clone") == (head, False, RULE_SHA, "git")


@needs_git
@pytest.mark.parametrize("files, expected", [
    ({"notes.txt": "n\n"}, True), ({"freemocap/new.py": "n\n"}, True), ({"shadow.py": "n\n"}, True),
    ({"decisions/b.md": "n\n"}, False), ({"plans/p.md": "n\n"}, False), ({"NOTES.md": "n\n"}, False),
    ({"freemocap/decisions/b.md": "n\n"}, False), ({".vscode/settings.json": "{}"}, False),
    ({"freemocap/x.pyd": "n\n"}, True), ({"freemocap/__pycache__/a.pyc": "n\n"}, False),
    ({"freemocap/run.log": "n\n"}, False), ({"freemocap-ui/node_modules/p/i.js": "n\n"}, False),
    ({"freemocap-ui/dist/index.html": "n\n"}, False), ({"freemocap/a.py": "a = 2\n"}, True),
    ({"uv.lock": "v\n"}, True), ({"freemocap-ui/package-lock.json": "{ }\n"}, True),
    ({"freemocap-docs/package-lock.json": "{ }\n"}, False), ({"README.md": "s\n"}, False)])
def test_one_change_from_a_clean_checkout(repo, files, expected):
    """A tracked change, an untracked file and an ignored file, each by its class."""
    root, head = repo
    write(root, files)
    assert source_tree.read(root) == (head, expected, RULE_SHA, "git")
    restore(root)
    assert source_tree.read(root) == (head, False, RULE_SHA, "git")


@needs_git
@pytest.mark.parametrize("files, expected", [
    ({"freemocap/sub/.gitignore": "x\n"}, True), ({"freemocap/dist/.gitignore": "*\n"}, True),
    ({"dist/.gitignore": "*\n"}, False), ({".pytest_cache/.gitignore": "*\n", ".ruff_cache/.gitignore": "*\n",
                                           ".venv/.gitignore": "*\n"}, False)])
def test_an_untracked_or_ignored_gitignore(repo, files, expected):
    """An untracked `.gitignore` in a code folder and an ignored one (`dist/` is in `.gitignore`) count. The marker
    of a build at the root and the `.gitignore` of a tool cache do not."""
    root, head = repo
    write(root, {".gitignore": GITIGNORE + ".pytest_cache/\n.ruff_cache/\n.venv/\n"})
    git(root, "commit", "-q", "-am", "b")
    head = git(root, "rev-parse", "HEAD")
    write(root, files)
    assert source_tree.read(root) == (head, expected, RULE_SHA, "git")


@needs_git
def test_a_mode_bit_change_never_counts_and_a_content_change_does(repo):
    root, head = repo
    for name in ("freemocap/a.py", "freemocap/x.bin"):
        git(root, "update-index", "--chmod=+x", name)
        assert source_tree.read(root) == (head, False, RULE_SHA, "git"), name
    write(root, {"freemocap/a.py": "a = 3\n"})
    assert source_tree.read(root)[1] is True


@needs_git
def test_a_root_inside_another_repository_gives_not_top_and_no_commit_gives_git_failed(repo, clean_git):
    """A clone unpacked inside another repository must not report the commit of the outer repository."""
    root, _ = repo
    inner = root / "vendored" / "src"
    (inner / ".git").mkdir(parents=True)  # not a valid repository: git looks above it
    (inner / "freemocap").mkdir()
    assert source_tree.read(inner) == (None, None, None, "not-top")
    empty = clean_git / "empty"
    empty.mkdir()
    git(empty, "init", "-q")
    assert source_tree.read(empty) == (None, None, None, "git-failed")


@needs_git
def test_a_tree_that_lost_the_rule_file_of_its_commit_is_modified(repo):
    root, head = repo
    (root / "certify-tree-rule.toml").unlink()
    assert source_tree.read(root) == (head, True, RULE_SHA, "git")
    write(root, {"certify-tree-rule.toml": "not a rule"})
    assert source_tree.read(root) == (head, True, RULE_SHA, "git")


@needs_git
def test_a_commit_with_no_rule_file_gives_no_value_and_no_rule(repo):
    """Also when the tree holds a rule file that the commit does not hold. An invalid rule file in the commit gives
    no `tree_rule`."""
    root, _ = repo
    git(root, "rm", "-q", "--cached", "certify-tree-rule.toml")
    git(root, "commit", "-q", "-m", "b")
    head = git(root, "rev-parse", "HEAD")
    assert source_tree.read(root) == (head, None, None, "no-rule")
    (root / "certify-tree-rule.toml").unlink()
    assert source_tree.read(root) == (head, None, None, "no-rule")
    write(root, {"certify-tree-rule.toml": "not a rule"})
    git(root, "add", "certify-tree-rule.toml")
    git(root, "commit", "-q", "-m", "c")
    assert source_tree.read(root) == (git(root, "rev-parse", "HEAD"), True, None, "git")


@needs_git
def test_a_git_variable_of_the_caller_changes_nothing(repo, clean_git, monkeypatch):
    root, head = repo
    monkeypatch.setenv("GIT_DIR", str(clean_git / "nowhere"))
    monkeypatch.setenv("GIT_INDEX_FILE", str(clean_git / "nowhere-index"))
    assert source_tree.read(root) == (head, False, RULE_SHA, "git")


def test_no_git_on_path(tmp_path, monkeypatch):
    monkeypatch.setattr(source_tree, "GIT", [str(tmp_path / "no-such-git")])
    assert source_tree.read(tmp_path) == (None, None, None, "no-git")


def test_a_hanging_git_is_killed_at_the_deadline(tmp_path, monkeypatch):
    """The stand-in for git starts a child that sleeps; the read kills the tree and gives `git-timed-out` in time."""
    child = "import subprocess, sys; subprocess.run([sys.executable, '-c', 'import time; time.sleep(60)'])"
    monkeypatch.setattr(source_tree, "GIT", [sys.executable, "-c", child])
    monkeypatch.setattr(source_tree, "DEADLINE_S", 1.0)
    begun = time.monotonic()
    assert source_tree.read(tmp_path) == (None, None, None, "git-timed-out")
    assert time.monotonic() - begun < 1.0 + 2 * source_tree.KILL_WAIT_S + 2.0


def test_each_call_is_read_only_with_no_console_window_and_one_deadline(tmp_path, monkeypatch):
    """Each call starts with the read-only options, gets `CREATE_NO_WINDOW` on Windows and the time left of one
    deadline."""
    seen = []
    rule_bytes = (REPO / "certify-tree-rule.toml").read_bytes()
    answers = iter([b"\n" + b"a" * 40 + b"\n", b"100644 blob " + b"b" * 40 + b"\tcertify-tree-rule.toml\0", rule_bytes,
                    b"H freemocap/a.py\0", b"", b""])

    class Process:
        pid = -1

        def __init__(self, args, stdout, creationflags, **options):
            seen.append((args, creationflags))
            stdout.write(next(answers))

        def wait(self, timeout):
            seen.append(timeout)
            return 0

    shutil.copyfile(REPO / "certify-tree-rule.toml", tmp_path / "certify-tree-rule.toml")
    clock = iter([0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0])
    monkeypatch.setattr(source_tree, "CLOCK", lambda: next(clock))
    monkeypatch.setattr(source_tree.subprocess, "Popen", Process)
    assert source_tree.read(tmp_path) == ("a" * 40, False, RULE_SHA, "git")
    starts = [item for item in seen if isinstance(item, tuple)]
    assert [args[1:5] for args, _ in starts] == [source_tree.COMMON] * 6
    assert all(flags == (0x08000000 if os.name == "nt" else 0) for _, flags in starts)
    assert [item for item in seen if not isinstance(item, tuple)] == [9.0, 8.0, 7.0, 6.0, 5.0, 4.0]
    tail = len(source_tree.ROOT_PATTERNS) + 1
    assert starts[5][0][-tail - 5:] == [*RULE["repo"]["code_roots"], *source_tree.ROOT_PATTERNS, source_tree.IGNORE_FILES]
