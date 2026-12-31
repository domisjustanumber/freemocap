import json
import signal
import subprocess
import sys
import threading
import time
from functools import partial

import pytest
from freemocap_plugin_kit import running

from conftest import EXAMPLE

START = "from freemocap_plugin_kit import connect, PluginError, RefusedError\n"


def test_print_and_other_programs_do_not_break_the_messages(launch):
    outcome = launch(
        START
        + """
import subprocess, sys
with connect() as host:
    print("from print")
    subprocess.run([sys.executable, "-c", "import sys; print('from a program'); sys.exit(len(sys.stdin.read()))"], check=True)
    host.notice("Grüße\\nsecond line")
"""
    )
    assert outcome.kind == "nothing"
    assert launch.answers.shown == [("notice", "Grüße\nsecond line")]
    assert "from print" in launch.log and "from a program" in launch.log


def test_pydantic_refuses_an_answer_and_the_screen_shows_again_without_the_hidden_field(
    launch, tmp_path
):
    outcome = launch(
        START
        + """
from pydantic import BaseModel, DirectoryPath, SecretStr
class Sign(BaseModel):
    folder: DirectoryPath
    key: SecretStr
with connect() as host:
    answer = host.ask(Sign)
    host.notice(answer.folder.name + str(len(answer.key.get_secret_value())))
""",
        {
            "answers": [
                {"folder": "missing", "key": "top-secret"},
                {"folder": str(tmp_path), "key": "top-secret"},
            ]
        },
    )
    assert outcome.kind == "nothing"
    first, second, notice = launch.answers.shown
    assert first[1]["errors"] == {} and list(second[1]["errors"]) == ["folder"]
    assert notice == ("notice", tmp_path.name + "10")
    assert "top-secret" not in str(launch.answers.shown) + launch.log


def test_an_answer_that_the_screen_does_not_allow_never_reaches_the_plugin(launch):
    launch(
        START
        + """
with connect() as host:
    host.notice(host.choose("Project", {"a": "Project A", "b": "Project B"}))
""",
        {"answers": [{"choice": "c"}, {"choice": "b"}]},
    )
    assert [
        what["errors"] for kind, what in launch.answers.shown if kind == "screen"
    ] == [{}, {"choice": "Pick one of the options."}]
    assert launch.answers.shown[-1] == ("notice", "b")


@pytest.mark.parametrize(
    ("code", "message"),
    [
        (
            "raise PluginError('Your project has no trained model.')",
            "Your project has no trained model.",
        ),
        ("raise ValueError('internal')", "Its log has the details"),
        (
            "host.open_address('file:///C:/Windows/system32/calc.exe')",
            "not an https address",
        ),
        ("host.show_picture('../secret.png')", "stopped with an error"),
        (
            "host.ask({'type': 'object', 'properties': {'x': {'type': 'object'}}})",
            "FreeMoCap cannot draw this screen",
        ),
        ("host.done(models=[])", "handed back no model"),
    ],
)
def test_a_plugin_that_fails_gives_a_sentence_for_the_user(launch, code, message):
    outcome = launch(START + f"with connect() as host:\n    {code}\n")
    assert outcome.kind == "failed" and message in outcome.message, launch.log


def test_text_that_is_no_message_ends_the_launch(launch):
    assert "is not JSON" in launch("print('hello')").message
    assert (
        "first message" in launch('print(\'{"method": "done", "params": {}}\')').message
    )


@pytest.mark.parametrize(
    "handler",
    [signal.default_int_handler, signal.SIG_IGN],
    ids=["normal", "started in the background"],
)
def test_a_cancel_lets_the_plugin_clean_up(launch, tmp_path, request, handler):
    # On Linux and macOS the plugin inherits an ignored SIGINT, as it does below a shell that uses `&`.
    request.addfinalizer(
        partial(signal.signal, signal.SIGINT, signal.signal(signal.SIGINT, handler))
    )
    cancel = threading.Event()
    threading.Timer(1.5, cancel.set).start()
    begin = time.monotonic()
    outcome = launch(
        START
        + """
import time
from pathlib import Path
with connect() as host:
    try:
        host.progress(None, "Working")
        for _ in range(300):
            time.sleep(0.1)
    finally:
        Path("cleaned").touch()
""",
        cancel=cancel,
    )
    assert (
        outcome.kind == "cancelled" and (tmp_path / "work/cleaned").exists()
    ), launch.log
    assert time.monotonic() - begin < running.CANCEL_SECONDS


def test_a_plugin_that_ignores_a_cancel_ends_with_its_programs(
    launch, tmp_path, monkeypatch
):
    monkeypatch.setattr(running, "CANCEL_SECONDS", 1)
    cancel = threading.Event()
    threading.Timer(2, cancel.set).start()
    outcome = launch(
        START
        + """
import subprocess, sys, time
host = connect()
child = "import time\\nfrom pathlib import Path\\nwhile True:\\n    Path('beat').write_text(str(time.time()))\\n    time.sleep(0.1)"
subprocess.Popen([sys.executable, "-c", child])
while True:
    try:
        time.sleep(1)
    except KeyboardInterrupt:
        pass
""",
        cancel=cancel,
    )
    assert outcome.kind == "cancelled"
    time.sleep(0.5)
    beat = (tmp_path / "work/beat").read_text()
    time.sleep(1)
    assert (tmp_path / "work/beat").read_text() == beat


def test_the_example_goes_from_start_to_hand_over():
    done = subprocess.run(
        [
            sys.executable,
            "-m",
            "freemocap_plugin_kit.test_host",
            str(EXAMPLE),
            "--answers",
            str(EXAMPLE / "answers.json"),
            "--python",
            sys.executable,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert done.returncode == 0 and "imported: demo-mouse" in done.stdout, (
        done.stdout + done.stderr
    )


def test_the_example_asks_for_another_name_when_one_is_taken(tmp_path):
    script = json.loads((EXAMPLE / "answers.json").read_text(encoding="utf-8"))
    script["taken_names"] = ["demo-mouse"]
    script["answers"].append({"name": "Second mouse", "license": "MIT"})
    (tmp_path / "answers.json").write_text(json.dumps(script), encoding="utf-8")
    done = subprocess.run(
        [
            sys.executable,
            "-m",
            "freemocap_plugin_kit.test_host",
            str(EXAMPLE),
            "--answers",
            str(tmp_path / "answers.json"),
            "--python",
            sys.executable,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert "imported: second-mouse" in done.stdout, done.stdout + done.stderr


def test_a_validator_of_the_author_gives_its_own_sentence(launch):
    launch(
        START
        + """
from pydantic import BaseModel, field_validator
class Name(BaseModel):
    name: str
    @field_validator("name")
    @classmethod
    def check(cls, name):
        if name == "bad":
            raise ValueError("Take another name.")
        return name
with connect() as host:
    host.ask(Name)
""",
        {"answers": [{"name": "bad"}, {"name": "good"}]},
    )
    assert launch.answers.shown[1][1]["errors"] == {"name": "Take another name."}


def test_a_plugin_reads_an_installed_pipeline(launch):
    pipeline = {"pipeline_id": "body", "nodes": []}
    entry = {"key": "body@skellytracker", "name": "Body", "description": ""}
    outcome = launch(
        START
        + """
with connect() as host:
    (entry,) = host.list_pipelines()
    host.notice(str(sorted(entry)) + host.get_pipeline(entry["key"])["pipeline_id"])
    try:
        host.get_pipeline("other")
    except RefusedError as error:
        host.notice(str(error))
""",
        {"pipelines": [{**entry, "pipeline": pipeline}]},
    )
    assert outcome.kind == "nothing", launch.log
    first, second = (what for _, what in launch.answers.shown)
    assert first == "['description', 'key', 'name']body"
    assert "no pipeline other" in second


def test_an_answer_that_comes_after_a_cancel_is_no_fault(launch, monkeypatch):
    cancel = threading.Event()

    def ask(self, schema, values, errors):
        cancel.set()
        time.sleep(0.5)  # the cancel closes the pipe in this time
        return {"name": "late"}

    monkeypatch.setattr("freemocap_plugin_kit.test_host.ScriptedAnswers.ask", ask)
    outcome = launch(
        START
        + """
with connect() as host:
    host.ask({"type": "object", "properties": {"name": {"type": "string"}}})
""",
        cancel=cancel,
    )
    assert outcome.kind == "cancelled"


def test_a_file_that_a_library_writes_cannot_run_as_a_module(launch, tmp_path):
    outcome = launch(
        """
from pathlib import Path
Path("colorsys.py").write_text("raise SystemExit(3)", encoding="utf-8")
Path("planted.py").write_text("", encoding="utf-8")
import colorsys
import importlib.util
assert importlib.util.find_spec("small") is not None
assert importlib.util.find_spec("planted") is None
from freemocap_plugin_kit.author import connect
with connect():
    pass
"""
    )
    assert outcome.kind == "nothing", launch.log
    assert (tmp_path / "work/planted.py").exists()
    assert not (tmp_path / "planted.py").exists()
