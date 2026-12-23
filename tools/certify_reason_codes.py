#!/usr/bin/env python3
"""Print the reason codes of freemocap that need an entry in its template file, one on each line.

Usage::

    python tools/certify_reason_codes.py [ROOT] > codes.txt

The codes are the keys of ``REASON_TEXTS`` in ``freemocap/certification.py``. From templates
format 1.0.0-alpha.2, a code that only a ``record-only`` check writes has an entry too
(skellyspecs ``failure-text.md``, ADR-9BCA). The common codes of format 5.3, for example
``raised``, are in the common template file of skellyspecs and not in ``REASON_TEXTS``. The
adapter ``freemocap/tests/skellyspecs_adapter.py`` gives the list to the suite ``certify-reports`` of
skellyspecs, so that the template file ``certify-templates.toml`` has an entry for each code.

The tool reads the file with ``ast`` and does not import the product: the doc checks install only
the dev group. Standard library only. It exits 1 when it cannot find ``REASON_TEXTS``.
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

SOURCE = Path("freemocap") / "certification.py"


def assigned(tree: ast.Module, name: str) -> ast.expr | None:
    """The value of the module-level assignment to ``name``, or None."""
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == name for t in node.targets):
            return node.value
        if isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) and node.target.id == name:
            return node.value
    return None


def reason_codes(source: str) -> list[str]:
    """The keys of ``REASON_TEXTS``, in their order."""
    texts = assigned(ast.parse(source), "REASON_TEXTS")
    if not isinstance(texts, ast.Dict):
        raise ValueError("REASON_TEXTS is not a module-level dict")
    return [ast.literal_eval(key) for key in texts.keys if key is not None]


def main(argv: list[str]) -> int:
    root = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[1]
    try:
        codes = reason_codes((root / SOURCE).read_text(encoding="utf-8"))
    except (OSError, ValueError, SyntaxError) as error:
        print(f"certify_reason_codes: {error}", file=sys.stderr)
        return 1
    sys.stdout.write("".join(f"{code}\n" for code in codes))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
