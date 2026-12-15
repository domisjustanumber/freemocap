"""The list of the certify check names of freemocap (skellycertify ADR-J96E, report-format.md 5.7; ADR-DDP1).

The tests check these rules:

- The key `certify_spec` of the table `[check_other_systems]` of `kit.toml` in the repository root names the list.
  The list is one YAML file.
- Its top-level key `checks` holds a block list of entries. Each entry has `name` (text) and `level` (a list of
  `quick`, `full` or both, with no repeat). An entry can also have `device_classes` (a list of text), `failure_facts`
  (format 1.13.0, 5.7: a list of fact keys, with no repeat) and `stages` (a list of the words of its fact `stage`).
  The names are unique.
- A placeholder is a lower-case word in `<` and `>`. It matches one or more characters of `[A-Za-z0-9_.:@-]`. A name
  with each placeholder replaced matches the check name pattern of report-format.md 3.4. A name must not be one
  placeholder alone.
- The list and the code have the same names with the same levels, in both directions: `QUICK_CHECKS` at `quick`, and
  the names of `_full_names` at `full`, where `posthoc:<label>` is one entry for all EP and GPU pairs.
- Each check name that a run writes matches an entry of the list.
- The module docstring of `freemocap/certification.py` names each check of the list in a code span.
- Each entry has `failure_facts` (format 1.13.0, 5.7): a list of the facts that freemocap writes, the facts of a caught
  exception (`certification.FAILURE_FACTS`), `stage` and `exit_code`. When the skellyspecs checkout is beside freemocap, each is
  a fact of its word list `certify-reports/failure-facts.toml` (5.9). A failed check of a run writes only the facts of
  its entry (`test_certification_sessions.py`).
"""

from __future__ import annotations

import re
import tomllib
from pathlib import Path

import yaml

from freemocap import certification

ROOT = Path(__file__).resolve().parents[2]
CHECK_NAME = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.:@-]{0,127}$")  # report-format.md 3.4
PLACEHOLDER = re.compile(r"<[a-z]+>")
LEVELS = {"quick", "full"}
WRITTEN_FACTS = {*certification.FAILURE_FACTS, "stage", "exit_code"}  # `exit_code`: a crashed child or interrupted run
FACTS_LIST = ROOT.parent / "skellyspecs" / "certify-reports" / "failure-facts.toml"
WORD = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$")  # a word of a fact (format 1.13.0, 5.9)


def _entries() -> list[dict]:
    with (ROOT / "kit.toml").open("rb") as file:
        spec = ROOT / tomllib.load(file)["check_other_systems"]["certify_spec"]
    data = yaml.safe_load(spec.read_text(encoding="utf-8"))
    assert isinstance(data, dict) and isinstance(data.get("checks"), list), "the top-level key `checks` holds a list"
    return data["checks"]


def _pattern(template: str) -> re.Pattern[str]:
    parts = PLACEHOLDER.split(template)
    return re.compile("[A-Za-z0-9_.:@-]+".join(re.escape(part) for part in parts))


def test_each_entry_has_the_form_of_the_list() -> None:
    names = []
    for entry in _entries():
        assert isinstance(entry, dict) and isinstance(entry.get("name"), str), entry
        level = entry.get("level")
        assert isinstance(level, list) and level and set(level) <= LEVELS and len(set(level)) == len(level), entry
        classes = entry.get("device_classes", [])
        assert isinstance(classes, list) and all(isinstance(item, str) for item in classes), entry
        for key in ("failure_facts", "stages"):
            words = entry.get(key, [])
            assert isinstance(words, list) and all(isinstance(item, str) and WORD.match(item) for item in words), entry
            assert len(set(words)) == len(words), entry
        names.append(entry["name"])
    assert len(names) == len(set(names)), "each name is in the list one time"


def test_each_name_obeys_the_placeholder_grammar() -> None:
    for entry in _entries():
        name = entry["name"]
        assert not PLACEHOLDER.fullmatch(name), f"{name}: a name must not be one placeholder alone"
        assert CHECK_NAME.match(PLACEHOLDER.sub("x", name)), f"{name}: not a check name with its placeholders filled"


def test_the_list_and_the_code_have_the_same_checks_and_levels() -> None:
    listed = {entry["name"]: set(entry["level"]) for entry in _entries()}
    code: dict[str, set[str]] = {}
    for level, names in (("quick", certification.QUICK_CHECKS), ("full", certification._full_names([("<label>",)]))):
        for name in names:
            code.setdefault(name, set()).add(level)
    assert listed == code


def test_each_name_that_a_run_writes_matches_an_entry() -> None:
    patterns = [_pattern(entry["name"]) for entry in _entries()]
    written = [*certification.QUICK_CHECKS, *certification._full_names([("cpu",), ("directml:gpu-0",)])]
    for name in written:
        assert any(pattern.fullmatch(name) for pattern in patterns), f"{name} matches no entry of the list"


def test_the_docstring_names_each_check() -> None:
    missing = [entry["name"] for entry in _entries() if f"`{entry['name']}`" not in certification.__doc__]
    assert not missing, f"the docstring of freemocap/certification.py does not name {missing}"


def test_each_entry_lists_its_failure_facts_from_the_word_list() -> None:
    known = set(tomllib.loads(FACTS_LIST.read_text(encoding="utf-8"))["facts"]) if FACTS_LIST.is_file() else WRITTEN_FACTS
    for entry in _entries():
        facts = entry.get("failure_facts")
        assert isinstance(facts, list) and len(facts) == len(set(facts)) and "exit_code" in facts, entry
        assert set(facts) <= WRITTEN_FACTS & known, entry
