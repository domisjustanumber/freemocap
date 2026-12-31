import sys
from pathlib import Path

import pytest
from freemocap_plugin_kit.running import run_plugin
from freemocap_plugin_kit.test_host import ScriptedAnswers

EXAMPLE = Path(__file__).parents[1] / "examples" / "example-plugin"


class Launch:
    """Run a small plugin that is a text of Python."""

    def __init__(self, folder: Path) -> None:
        self.folder, self.log_file = folder, folder / "log.txt"

    def __call__(self, code: str, script: dict | None = None, *, cancel=None):
        (self.folder / "small.py").write_text(code, encoding="utf-8")
        self.answers = ScriptedAnswers(script)
        with self.log_file.open("w+b") as log:
            return run_plugin(
                [sys.executable, "-m", "small"],
                name="small",
                folder=self.folder,
                work_folder=self.folder / "work",
                data_folder=self.folder / "data",
                answers=self.answers,
                log=log,
                freemocap_version="2.1.0",
                cancel=cancel,
            )

    @property
    def log(self) -> str:
        return self.log_file.read_text(encoding="utf-8")


@pytest.fixture
def launch(tmp_path):
    return Launch(tmp_path)
