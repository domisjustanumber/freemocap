"""Git in a source checkout and the shared tree rule of certify (`certify-tree-rule.toml`).

`read(root)` gives `(commit, tree_modified, tree_rule, tree_read)` of the source root `root`. It runs up to six
read-only git calls with one deadline of `DEADLINE_S`. At the deadline it kills the process tree of the call. It never
raises because of git. Only the commit, one boolean, the sha256 of the rule file as committed and one word leave it: no
path, file name or git text. A commit with no rule file gives `tree_modified` None with the word `no-rule`; a commit
that holds a rule file and a tree that lost it give True (skellycertify ADR-BDJ3, report format 1.11.0, 3.2).
`judge` is the rule. It is pure: the shared cases of `certify-tree-rule-cases.toml` test it.
"""

import contextlib
import hashlib
import os
import re
import subprocess
import tempfile
import time
import tomllib
from pathlib import Path, PurePosixPath

import psutil

GIT = ["git"]  # test seam
CLOCK = time.monotonic  # test seam
DEADLINE_S = 10.0
KILL_WAIT_S = 1.0
RULE_FILE = "certify-tree-rule.toml"
COMMIT = re.compile(r"[0-9a-f]{40}")
# No index refresh, no replace refs, no file system monitor: the calls write nothing and run no configured program.
COMMON = ["--no-optional-locks", "--no-replace-objects", "-c", "core.fsmonitor=false"]
KEEP_ENV = {"GIT_CONFIG_GLOBAL", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_NOSYSTEM"}
ROOT_PATTERNS = [":(top,glob)*.py", ":(top,glob)*.pyc", ":(top,glob)*.pyd", ":(top,glob)*.so",
                 ":(top,glob)*/__init__.py"]
IGNORE_FILES = ":(top,glob,icase)**/.gitignore"  # an ignored untracked `.gitignore` anywhere: call 2 does not list it
FILE_MODES = {"100644", "100755"}
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)  # a windowed app on Windows must not flash a console


class _NoAnswer(Exception):
    """A git call gave no answer. The argument is the word of `details.tree_read`."""


def calls(code_roots: list[str]) -> list[list[str]]:
    """The argument lists of the four calls, after `COMMON`."""
    return [["rev-parse", "--show-prefix", "HEAD"],
            ["ls-files", "-v", "-z", "--cached", "--others", "--exclude-per-directory=.gitignore"],
            ["-c", "core.fileMode=false", "-c", "diff.autoRefreshIndex=false", "diff", "HEAD", "--raw", "--numstat",
             "-z", "--no-renames", "--no-abbrev", "--ignore-submodules=none"],
            ["ls-files", "-z", "--others", "--ignored", "--exclude-per-directory=.gitignore", "--", *code_roots,
             *ROOT_PATTERNS, IGNORE_FILES]]


def _env() -> dict:
    """The environment less each `GIT_` variable of a caller (a hook sets `GIT_DIR`, `GIT_INDEX_FILE` and others)."""
    env = {name: value for name, value in os.environ.items()
           if not name.upper().startswith("GIT_") or name.upper() in KEEP_ENV}
    env["GIT_TERMINAL_PROMPT"] = "0"
    return env


def _kill_tree(process) -> None:
    """Kill the call and its children: a child of git (a filter, a hook) can keep the call alive."""
    try:
        parent = psutil.Process(process.pid)
        tree = parent.children(recursive=True) + [parent]
    except (psutil.Error, ValueError):
        tree = []
    for member in tree:
        with contextlib.suppress(psutil.Error):
            member.kill()
    with contextlib.suppress(OSError):
        process.kill()
    with contextlib.suppress(psutil.Error):
        psutil.wait_procs(tree, timeout=KILL_WAIT_S)
    with contextlib.suppress(subprocess.TimeoutExpired):
        process.wait(KILL_WAIT_S)


def _call(root: Path, args: list[str], deadline: float, raw: bool = False) -> str | bytes:
    left = deadline - CLOCK()
    if left <= 0:
        raise _NoAnswer("git-timed-out")
    try:
        out = tempfile.TemporaryFile()  # a file, not a pipe: a child of git that holds a pipe cannot block the wait
    except OSError:
        raise _NoAnswer("git-failed")
    try:
        try:
            process = subprocess.Popen([*GIT, *COMMON, *args], cwd=root, stdin=subprocess.DEVNULL, stdout=out,
                                       stderr=subprocess.DEVNULL, env=_env(), creationflags=NO_WINDOW)
        except OSError:
            raise _NoAnswer("no-git")
        try:
            code = process.wait(timeout=left)
        except subprocess.TimeoutExpired:
            _kill_tree(process)
            raise _NoAnswer("git-timed-out")
        if code != 0:
            raise _NoAnswer("git-failed")
        out.seek(0)
        data = out.read()
        return data if raw else data.decode("utf-8", errors="replace")
    finally:
        with contextlib.suppress(OSError):
            out.close()


def _strings(table: dict, key: str) -> bool:
    value = table.get(key)
    return isinstance(value, list) and all(isinstance(item, str) for item in value)


def load_rule(root: Path) -> dict | None:
    """The rule file of `root`, or None when it is missing, does not parse or has another form."""
    try:
        return parse_rule((Path(root) / RULE_FILE).read_bytes())
    except OSError:
        return None


def parse_rule(text: bytes) -> dict | None:
    """The rule of the bytes of a rule file, or None when they do not parse or have another form."""
    try:
        data = tomllib.loads(text.decode("utf-8"))
        shared, repo = data["shared"], data["repo"]
    except (ValueError, KeyError, TypeError):
        return None
    for table, keys in ((shared, ("allowed", "ignored_in_code")), (repo, ("code_roots", "allowed", "ignored_in_code"))):
        if not isinstance(table, dict) or type(table.get("version")) is not int or table["version"] < 1 \
                or not all(_strings(table, key) for key in keys):
            return None
    if "code" in repo and not _strings(repo, "code"):
        return None
    return data


def _matches(path: str, patterns: list[str]) -> bool:
    path = PurePosixPath(path.rstrip("/"))
    return any(path.full_match(pattern, case_sensitive=False) for pattern in patterns)


def _mode_only(raw: list[str] | None, added: str, deleted: str) -> bool:
    if raw is None or len(raw) != 5:
        return False
    old_mode, new_mode, old_id, new_id, status = raw
    return (status == "M" and old_mode != new_mode and {old_mode, new_mode} <= FILE_MODES
            and ((added, deleted) == ("0", "0") or (old_id == new_id and old_id.strip("0") != "")))


def judge(listing: str, changes: str, ignored: str, rule: dict | None) -> bool:
    """True when one path is class A. `listing`, `changes` and `ignored` are the outputs of calls 2, 3 and 4."""
    if rule is None:
        return True
    shared, repo = rule["shared"], rule["repo"]
    code = repo.get("code", [])

    def class_a(path: str, not_counted: list[str]) -> bool:
        return path.rstrip("/").casefold() == RULE_FILE or _matches(path, code) or not _matches(path, not_counted)

    allowed = shared["allowed"] + repo["allowed"]
    for record in filter(None, listing.split("\0")):
        tag, path = record[:1], record[2:]
        # M: unmerged; S and lower case: marked skip-worktree or assume-unchanged, so git hides their edits
        if tag in ("M", "S") or tag.islower() or (tag == "?" and class_a(path, allowed)):
            return True
    fields, raw, numstat, index = changes.split("\0"), {}, [], 0
    while index < len(fields):
        field = fields[index]
        if field.startswith(":"):
            raw[fields[index + 1] if index + 1 < len(fields) else ""] = field[1:].split(" ")
            index += 2
            continue
        if field:
            parts = field.split("\t", 2)
            if len(parts) != 3:
                return True  # a record of another form counts
            numstat.append(parts)
        index += 1
    # a path with a --raw record and no --numstat record has the content of the commit (line ends only)
    if any(not _mode_only(raw.get(path), added, deleted) and class_a(path, allowed) for added, deleted, path in numstat):
        return True
    in_code = shared["ignored_in_code"] + repo["ignored_in_code"]
    # an ignored `.gitignore` counts unless `allowed` matches it, also outside a code root
    return any(class_a(path, allowed if PurePosixPath(path).name.casefold() == ".gitignore" else in_code)
               for path in filter(None, ignored.split("\0")))


def read(root: Path) -> tuple[str | None, bool | None, str | None, str]:
    """(commit, tree_modified, tree_rule, tree_read) of the source root `root`. Call 1 must give an empty prefix: a
    root inside another repository gives `not-top`, never the commit of the other repository. `tree_rule` is the
    sha256 of the rule file of the commit, or None when that file is not a valid rule."""
    deadline = CLOCK() + DEADLINE_S
    try:
        lines = _call(root, calls([])[0], deadline).splitlines()
        if len(lines) != 2 or lines[0] or not COMMIT.fullmatch(lines[1]):
            return None, None, None, "not-top"
        commit = lines[1]
        entry = _call(root, ["ls-tree", "-z", "HEAD", "--", RULE_FILE], deadline).split("\t", 1)[0].split(" ")
        if len(entry) != 3 or entry[1] != "blob":
            return commit, None, None, "no-rule"  # the commit has no rule file: no proof of a change
        committed = _call(root, ["cat-file", "blob", entry[2]], deadline, raw=True)
        tree_rule = hashlib.sha256(committed).hexdigest() if parse_rule(committed) else None
        rule = load_rule(root)
        if rule is None:
            return commit, True, tree_rule, "git"
        listing, changes, ignored = (_call(root, args, deadline) for args in calls(rule["repo"]["code_roots"])[1:])
        return commit, judge(listing, changes, ignored, rule), tree_rule, "git"
    except _NoAnswer as answer:
        return None, None, None, answer.args[0]
