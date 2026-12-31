from enum import Enum
from typing import Literal, Optional

import pytest
from freemocap_plugin_kit.screens import (
    answer_errors,
    flatten,
    kind_of,
    screen_problems,
    without_hidden,
)
from pydantic import BaseModel, DirectoryPath, Field, FilePath, SecretStr


class Color(Enum):
    RED = "red"
    BLUE = "blue"


class Everything(BaseModel):
    """One field of each kind."""

    folder: DirectoryPath
    weights: FilePath
    key: SecretStr
    run: Literal["train1", "train2"]
    only: Literal["one"]
    color: Color
    half: bool = False
    size: int = Field(640, ge=32, le=2048, multiple_of=32)
    share: float = Field(0.5, gt=0, lt=1)
    name: str = Field(max_length=5)
    points: list[str] = []
    note: Optional[str] = None


SCREEN = flatten(Everything.model_json_schema())
GOOD = {
    "folder": "a",
    "weights": "b",
    "key": "secret",
    "run": "train1",
    "only": "one",
    "color": "red",
    "name": "mouse",
}


def test_each_python_type_gives_a_kind_that_freemocap_draws():
    assert screen_problems(SCREEN) == []
    assert {name: kind_of(field) for name, field in SCREEN["properties"].items()} == {
        "folder": "folder",
        "weights": "file",
        "key": "hidden",
        "run": "pick",
        "only": "pick",
        "color": "pick",
        "half": "tick",
        "size": "whole number",
        "share": "number",
        "name": "text",
        "points": "names",
        "note": "text",
    }
    assert "note" not in SCREEN["required"]


class Inner(BaseModel):
    x: int


class Nested(BaseModel):
    inner: Inner
    numbers: list[int]


def test_a_field_of_another_kind_is_refused_with_its_name():
    problems = screen_problems(flatten(Nested.model_json_schema()))
    assert [problem.partition(":")[0] for problem in problems] == ["inner", "numbers"]


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("folder", ""),
        ("run", "train3"),
        ("half", 1),
        ("size", 33),
        ("size", 16),
        ("size", 4096),
        ("size", 64.0),
        ("size", True),
        ("share", 0),
        ("share", 1),
        ("name", "too long"),
        ("points", ["a", 1]),
        ("points", "nose"),
        ("unknown", 1),
    ],
)
def test_a_wrong_answer_gives_an_error_at_its_field(field, value):
    assert answer_errors(SCREEN, GOOD) == {}
    assert list(answer_errors(SCREEN, {**GOOD, field: value})) == [field]


def test_a_missing_answer_and_the_hidden_fields():
    assert list(
        answer_errors(
            SCREEN, {name: value for name, value in GOOD.items() if name != "run"}
        )
    ) == ["run"]
    assert "key" not in without_hidden(SCREEN, GOOD)


def test_the_name_of_a_class_becomes_a_title_in_words():
    from freemocap_plugin_kit.screens import words

    assert [words(name) for name in ("ChooseModel", "Folder", "SignIn2Account")] == [
        "Choose model",
        "Folder",
        "Sign in2 account",
    ]
