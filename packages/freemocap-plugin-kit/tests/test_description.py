import pytest
from freemocap_plugin_kit import INTERFACE
from freemocap_plugin_kit.description import (
    SYSTEMS,
    DescriptionError,
    read_description,
    speaks,
    why_not,
)

from conftest import EXAMPLE

GOOD = (EXAMPLE / "pyproject.toml").read_text(encoding="utf-8")


def test_the_example_can_be_launched_here():
    description = read_description(EXAMPLE)
    assert (description.name, description.type, description.module) == (
        "example",
        "converter",
        "example_plugin",
    )
    assert [why_not(description, INTERFACE, system) for system in SYSTEMS] == [
        None,
        None,
        None,
    ]


@pytest.mark.parametrize(
    ("old", "new", "text"),
    [
        ('name = "example"', 'name = "Example"', "not a plugin name"),
        ('name = "example"', 'name = "user"', "not a plugin name"),
        (
            'module = "example_plugin"',
            'module = "-c"',
            "not the name of a Python module",
        ),
        ('interface = "2.1.0-alpha.1"', 'interface = "two"', "not a version"),
        ('"linux-x86_64"', '"amiga"', "systems"),
        ("sidecar = ", "sidecars = ", "writes"),
        ("[tool.freemocap.plugin]", "[tool.freemocap.other]", "has no table"),
    ],
)
def test_a_wrong_description_tells_the_author_what_is_wrong(tmp_path, old, new, text):
    assert old in GOOD
    (tmp_path / "pyproject.toml").write_text(GOOD.replace(old, new), encoding="utf-8")
    with pytest.raises(DescriptionError, match=text):
        read_description(tmp_path)


@pytest.mark.parametrize(
    ("ours", "needed", "runs"),
    [
        ("2.4.0", "2.4.0", True),
        ("2.10.0", "2.4.0", True),
        ("2.4.0", "2.4.1", False),
        ("3.0.0", "2.4.0", False),
        ("2.1.0-alpha.1", "2.1.0-alpha.1", True),
        ("2.1.0", "2.1.0-alpha.1", False),
        ("2.1.0-alpha.2", "2.1.0-alpha.1", False),
    ],
)
def test_which_interface_runs_which_plugin(ours, needed, runs):
    assert speaks(ours, needed) is runs


def test_an_unknown_type_needs_a_newer_freemocap(tmp_path):
    (tmp_path / "pyproject.toml").write_text(
        GOOD.replace('type = "converter"', 'type = "blender"'), encoding="utf-8"
    )
    assert "newer FreeMoCap" in why_not(read_description(tmp_path), INTERFACE)
