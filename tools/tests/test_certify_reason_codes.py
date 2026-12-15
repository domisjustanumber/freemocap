"""`tools/certify_reason_codes.py` gives the codes of the template file without the product.

The tests check these rules:

- The codes are the keys of `REASON_TEXTS` in their order.
- The codes of this repository are the codes of the template file `certify-templates.toml`.
- A source without `REASON_TEXTS` exits 1.
"""

from __future__ import annotations

import tomllib
from pathlib import Path

import certify_reason_codes

ROOT = Path(__file__).resolve().parents[2]


def test_the_codes_are_the_keys_of_the_texts() -> None:
    source = 'REASON_TEXTS = {"a-b": "A.", "c": "C.", "d": "D."}\n'
    assert certify_reason_codes.reason_codes(source) == ["a-b", "c", "d"]


def test_the_codes_of_the_repository_are_the_codes_of_the_template_file() -> None:
    codes = certify_reason_codes.reason_codes((ROOT / certify_reason_codes.SOURCE).read_text(encoding="utf-8"))
    templates = tomllib.loads((ROOT / "certify-templates.toml").read_text(encoding="utf-8"))
    assert codes and set(codes) == set(templates["codes"])


def test_a_source_without_the_texts_exits_1(tmp_path, capsys) -> None:
    (tmp_path / "freemocap").mkdir()
    (tmp_path / "freemocap" / "certification.py").write_text("X = 1\n", encoding="utf-8")
    assert certify_reason_codes.main(["certify_reason_codes.py", str(tmp_path)]) == 1
    assert capsys.readouterr().out == ""
