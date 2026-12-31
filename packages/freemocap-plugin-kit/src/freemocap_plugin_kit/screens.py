"""The field kinds of a screen, and the checks of a screen and of its answers. Both sides use this module.

A screen is a flat JSON Schema: `specs/plugins/screens.md`.
"""
from __future__ import annotations

import re
from typing import Any

_ANY = {"title", "description", "default"}
_LIMITS = {"minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf"}
KINDS = {
    "folder": _ANY | {"type", "format"},
    "file": _ANY | {"type", "format"},
    "hidden": _ANY - {"default"} | {"type", "format", "writeOnly"},
    "pick": _ANY | {"type", "enum", "oneOf"},
    "tick": _ANY | {"type"},
    "whole number": _ANY | {"type"} | _LIMITS,
    "number": _ANY | {"type"} | _LIMITS,
    "text": _ANY | {"type", "minLength", "maxLength", "pattern"},
    "names": _ANY | {"type", "items", "minItems", "maxItems"},
}
"""Each kind that FreeMoCap draws, with the keywords that it reads."""

_FORMATS = {"directory-path": "folder", "file-path": "file", "password": "hidden"}
_TYPES = {
    "boolean": "tick",
    "integer": "whole number",
    "number": "number",
    "string": "text",
    "array": "names",
}


def kind_of(field: dict[str, Any]) -> str | None:
    """The kind of a field, or None when FreeMoCap does not draw it."""
    if "enum" in field or "oneOf" in field:
        return "pick"
    if field.get("type") == "string" and "format" in field:
        return _FORMATS.get(field["format"])
    if field.get("type") == "array" and field.get("items") != {"type": "string"}:
        return None
    return _TYPES.get(field.get("type"))  # type: ignore[arg-type]


def flatten(schema: dict[str, Any]) -> dict[str, Any]:
    """The schema of a Pydantic class as a flat screen: with no `$ref`, and with an optional field as a field that is not required."""
    definitions = schema.get("$defs", {})
    fields: dict[str, Any] = {}
    optional = set()
    for name, field in schema.get("properties", {}).items():
        choices = field.get("anyOf")
        if choices is not None and {"type": "null"} in choices and len(choices) == 2:
            inner = next(choice for choice in choices if choice != {"type": "null"})
            field = {
                **inner,
                **{key: value for key, value in field.items() if key != "anyOf"},
            }
            optional.add(name)
        if "$ref" in field:
            target = definitions.get(field["$ref"].rpartition("/")[2], {})
            field = {
                **target,
                **{key: value for key, value in field.items() if key != "$ref"},
            }
        if "const" in field:
            field = {
                **{key: value for key, value in field.items() if key != "const"},
                "enum": [field["const"]],
            }
        if field.get("default", 0) is None:
            field = {key: value for key, value in field.items() if key != "default"}
        fields[name] = field
    flat = {key: schema[key] for key in ("title", "description") if key in schema}
    required = [name for name in schema.get("required", []) if name not in optional]
    return {**flat, "type": "object", "properties": fields, "required": required}


def words(name: str) -> str:
    """The name of a class as a title: "ChooseModel" gives "Choose model"."""
    return re.sub(r"(?<=[a-z0-9])[A-Z]", lambda capital: f" {capital[0].lower()}", name)


def screen_problems(schema: Any) -> list[str]:
    """Each reason why FreeMoCap refuses the screen."""
    if (
        not isinstance(schema, dict)
        or schema.get("type") != "object"
        or not isinstance(schema.get("properties"), dict)
    ):
        return ["A screen is a JSON Schema with `type: object` and `properties`."]
    problems = []
    for name, field in schema["properties"].items():
        kind = kind_of(field) if isinstance(field, dict) else None
        if kind is None:
            problems.append(f"{name}: FreeMoCap does not draw this kind of field.")
            continue
        unknown = sorted(set(field) - KINDS[kind])
        if unknown:
            problems.append(f"{name}: a {kind} field has no {', '.join(unknown)}.")
        if kind == "pick" and not options_of(field):
            problems.append(
                f"{name}: a pick list needs one option or more, each `oneOf` entry with `const` and `title`."
            )
    for name in schema.get("required", []):
        if name not in schema["properties"]:
            problems.append(f"{name}: is required, but it is not a field.")
    return problems


def options_of(field: dict[str, Any]) -> list[Any]:
    """The values of a pick list."""
    if "enum" in field:
        return list(field["enum"])
    entries = field.get("oneOf", [])
    if not all(
        isinstance(entry, dict) and "const" in entry and "title" in entry
        for entry in entries
    ):
        return []
    return [entry["const"] for entry in entries]


def answer_errors(schema: dict[str, Any], answers: dict[str, Any]) -> dict[str, str]:
    """The fields with an answer that the screen does not allow, each with a sentence for the user."""
    errors = {
        name: "This screen has no such field."
        for name in answers
        if name not in schema["properties"]
    }
    for name, field in schema["properties"].items():
        if name not in answers:
            if name in schema.get("required", []):
                errors[name] = "Give an answer."
        elif message := _error(field, answers[name]):
            errors[name] = message
    return errors


def _error(field: dict[str, Any], value: Any) -> str | None:
    kind = kind_of(field)
    if kind == "pick":
        # `1 == True` in Python, so the types count too.
        return (
            None
            if any(
                value == option and type(value) is type(option)
                for option in options_of(field)
            )
            else "Pick one of the options."
        )
    if kind == "tick":
        return None if isinstance(value, bool) else "Give yes or no."
    if kind in ("whole number", "number"):
        if isinstance(value, bool) or not isinstance(
            value, int if kind == "whole number" else (int, float)
        ):
            return (
                "Give a whole number." if kind == "whole number" else "Give a number."
            )
        if value < field.get("minimum", value) or value > field.get("maximum", value):
            return _range(field)
        if "exclusiveMinimum" in field and value <= field["exclusiveMinimum"]:
            return f"Give more than {field['exclusiveMinimum']}."
        if "exclusiveMaximum" in field and value >= field["exclusiveMaximum"]:
            return f"Give less than {field['exclusiveMaximum']}."
        if kind == "whole number" and value % field.get("multipleOf", 1):
            return f"Give a multiple of {field['multipleOf']}."
        return None
    if kind == "names":
        if not isinstance(value, list) or not all(
            isinstance(item, str) for item in value
        ):
            return "Give a list of names."
        if (
            not field.get("minItems", 0)
            <= len(value)
            <= field.get("maxItems", len(value))
        ):
            return f"Give {field.get('minItems', 0)} to {field.get('maxItems', 'any number of')} names."
        return None
    if not isinstance(value, str):
        return "Give a text."
    if kind in ("folder", "file", "hidden") and not value:
        return "Give an answer."
    if (
        not field.get("minLength", 0)
        <= len(value)
        <= field.get("maxLength", len(value))
    ):
        return f"Give {field.get('minLength', 0)} to {field.get('maxLength', 'any number of')} characters."
    return None


def _range(field: dict[str, Any]) -> str:
    low, high = field.get("minimum"), field.get("maximum")
    if low is not None and high is not None:
        return f"Give a number from {low} to {high}."
    return f"Give {low} or more." if low is not None else f"Give {high} or less."


def without_hidden(schema: dict[str, Any], answers: dict[str, Any]) -> dict[str, Any]:
    """The answers that may be shown again or logged."""
    return {
        name: value
        for name, value in answers.items()
        if kind_of(schema["properties"].get(name, {})) != "hidden"
    }
