import io
import sys


def test_force_utf8_output_reconfigures_cp1252_and_tolerates_missing_streams(monkeypatch):
    from freemocap.__main__ import force_utf8_output

    piped = io.TextIOWrapper(io.BytesIO(), encoding="cp1252")
    monkeypatch.setattr(sys, "stdout", piped)
    monkeypatch.setattr(sys, "stderr", None)
    force_utf8_output()
    assert piped.encoding == "utf-8"
    piped.write("└>> line")
    piped.flush()
    assert piped.buffer.getvalue() == "└>> line".encode("utf-8")

    monkeypatch.setattr(sys, "stdout", object())
    force_utf8_output()


def test_a_child_interpreter_started_after_force_utf8_output_prints_utf8_to_a_pipe(monkeypatch):
    """A `-m freemocap` spawn child does not re-run `freemocap/__main__.py` (multiprocessing skips `*.__main__`), so it
    gets UTF-8 output only from the inherited variable (ADR-H3ZJ)."""
    import subprocess
    from freemocap.__main__ import force_utf8_output

    monkeypatch.delenv("PYTHONIOENCODING", raising=False)
    monkeypatch.setattr(sys, "stdout", io.TextIOWrapper(io.BytesIO(), encoding="cp1252"))
    force_utf8_output()
    child = subprocess.run([sys.executable, "-c", "import sys; print(sys.stdout.encoding, sys.stdout.errors, sys.stderr.encoding); print('└>>')"],
                           capture_output=True, timeout=60)
    assert child.returncode == 0 and child.stdout.decode("utf-8").split() == ["utf-8", "replace", "utf-8", "└>>"]
