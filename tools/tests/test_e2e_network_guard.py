"""Each Playwright file in `freemocap-ui/e2e/` uses the network guard of the tests (ADR-G9NA).

Only `freemocap-ui/e2e/fixtures/network-guard.ts` names the module `@playwright/test`, `playwright` or
`playwright-core` in quotes. Each other file imports `test`, `expect` and `_electron` from the guard.
"""

from __future__ import annotations

import re
from pathlib import Path

E2E = Path(__file__).resolve().parents[2] / "freemocap-ui" / "e2e"
GUARD = E2E / "fixtures" / "network-guard.ts"
PLAYWRIGHT = re.compile(r"""['"`](@playwright/test|playwright|playwright-core)(/[^'"`]*)?['"`]""")


def test_only_the_guard_imports_playwright() -> None:
    files = {path for path in E2E.rglob("*") if path.suffix in {".ts", ".tsx", ".js", ".mjs", ".cjs"}}
    found = {path for path in files if PLAYWRIGHT.search(path.read_text(encoding="utf-8"))}
    assert found == {GUARD}, "Import from ./fixtures/network-guard: " + ", ".join(sorted(p.name for p in found - {GUARD}))


def test_the_check_finds_each_form_of_import() -> None:
    for text in ("from '@playwright/test'", 'require("playwright")', "import('playwright-core/lib/server')"):
        assert PLAYWRIGHT.search(text)
    assert not PLAYWRIGHT.search("import AxeBuilder from '@axe-core/playwright'")
