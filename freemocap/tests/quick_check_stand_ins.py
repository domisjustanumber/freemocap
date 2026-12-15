"""The stand-ins for `skellytracker.certify` of `test_quick_check.py`. The quick check runs them in a real spawn child,
which imports this module: it imports only the standard library, so the child does not import the app and the test
module (ADR-7C82)."""
import os
import time

EP, DEVICE = "fake-ep", "gpu:10de:2484:0"
LABEL = "fake-ep@10de-2484-0"


# - Stand-ins for `skellytracker.certify`, run in the spawn child (module level, so the child can import them) -

def _report(result, reason=None):
    return {"checks": [{"name": f"{LABEL}:probe", "result": result, "reason": reason},
                       {"name": LABEL, "result": result, "reason": reason}], "evidence": {"reasons": []}}


def _progress(progress, done, total=5, state="running"):
    progress({"package": "skellytracker", "kind": "quick", "state": state, "step": None, "checks": [],
              "done": done, "total": total, "seconds_left": 0})


def certify_pass(level, progress, cancel, *, execution_providers, device, pipeline, abandon):
    assert (level, execution_providers, device) == ("quick", [EP], DEVICE) and pipeline is not None
    assert not abandon.is_set()  # given by the job's child, for a backend that dies (format 2.4)
    for done in range(40):  # far faster than skellytracker's 10 a second: the backend keeps only the newest
        _progress(progress, min(done, 5))
        time.sleep(0.01)
    return _report("pass")


def certify_fail(level, progress, cancel, **options):
    _progress(progress, 5, state="done")
    return _report("fail", "probe-l3-failed")


def certify_until_cancelled(level, progress, cancel, **options):
    _progress(progress, 1)
    while not cancel.is_set():
        time.sleep(0.05)
    return _report("not-run", "cancelled")


def certify_crash(level, progress, cancel, **options):
    _progress(progress, 1)
    os._exit(3)


def certify_raise(level, progress, cancel, **options):
    raise RuntimeError("C:/Users/<you>/private path")
