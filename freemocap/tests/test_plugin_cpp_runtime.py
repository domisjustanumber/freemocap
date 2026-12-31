"""The C++ runtime that a plugin gets from an installed FreeMoCap on a Windows that has none."""
import os
import sys

import pytest

from freemocap.core.plugins.plugin_launch import lend_cpp_runtime

pytestmark = pytest.mark.skipif(os.name != "nt", reason="Only Windows needs it.")


@pytest.mark.parametrize("frozen", [True, False])
def test_a_plugin_gets_only_the_libraries_that_windows_does_not_have(
    tmp_path, monkeypatch, frozen
):
    bundle, windows, base, environment = (
        tmp_path / name for name in ("bundle", "windows/System32", "base", ".venv")
    )
    for folder in (bundle, windows, base, environment / "Scripts"):
        folder.mkdir(parents=True)
    for name in ("msvcp140.dll", "MSVCP140_1.dll", "python313.dll"):
        (bundle / name).write_bytes(b"of FreeMoCap")
    (windows / "msvcp140.dll").write_bytes(b"of Windows")
    (environment / "pyvenv.cfg").write_text(
        f"home = {base}\nuv = 0.13.7\n", encoding="utf-8"
    )
    monkeypatch.setenv("SYSTEMROOT", str(windows.parent))
    monkeypatch.setattr(sys, "frozen", frozen, raising=False)
    monkeypatch.setattr(sys, "_MEIPASS", str(bundle), raising=False)
    lend_cpp_runtime(environment / "Scripts" / "python.exe")
    assert [path.name for path in base.iterdir()] == (
        ["MSVCP140_1.dll"] if frozen else []
    )
