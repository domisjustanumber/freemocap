"""The tables of the spec are equal to the code."""
import json
import re
from pathlib import Path

import pytest
from freemocap_plugin_kit import INTERFACE, running, screens

SPEC = Path(__file__).parents[3] / "specs" / "plugins"


def rows(page: str, heading: str) -> list[list[str]]:
    section = (
        (SPEC / page)
        .read_text(encoding="utf-8")
        .partition(f"## {heading}\n")[2]
        .partition("\n## ")[0]
    )
    lines = [line for line in section.splitlines() if line.startswith("|")]
    return [
        [cell.strip().strip("`") for cell in line.strip("|").split("|")]
        for line in lines[2:]
    ]


def test_the_messages():
    table = {row[0] for row in rows("README.md", "The messages")}
    assert table == set(running._METHODS)


def test_the_field_kinds():
    assert [row[0] for row in rows("screens.md", "A screen")] == list(screens.KINDS)


def test_the_version_and_the_time_of_a_cancel():
    text = (SPEC / "README.md").read_text(encoding="utf-8")
    assert (
        f"**Version:** {INTERFACE} " in text
        and f"has {running.CANCEL_SECONDS} seconds" in text
    )


def test_the_example_of_a_list_file_is_json():
    (example,) = re.findall(
        r"```json\n(.*?)```", (SPEC / "sources.md").read_text(encoding="utf-8"), re.S
    )
    assert json.loads(example)["format"] == INTERFACE


@pytest.mark.parametrize("page", sorted(SPEC.glob("*.md")), ids=lambda page: page.name)
def test_each_link_to_a_file_works(page):
    for target in re.findall(
        r"\]\((?!https?:)([^)#]+)", page.read_text(encoding="utf-8")
    ):
        assert (page.parent / target).exists(), target
