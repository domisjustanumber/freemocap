"""ADR-7C82: a pytest plugin that counts and times skellytracker `load_pipeline` and `check_pipeline` and Core
`pipeline_runs._output_schema` in the test process (a spawn child is not counted). It writes the totals and the
`load_pipeline` calls of each test file as JSON to `COUNTLOAD_OUT`.

    COUNTLOAD_OUT=<file outside git> PYTHONPATH=<checkout>;decisions/scripts python -m pytest freemocap/tests \
      -m "not e2e and not slow" -q -p no:cacheprovider -p 7C82_count_pipeline_loads

The wrappers are installed at import, before a conftest can call them."""
import collections
import functools
import json
import os
import time

STATS = collections.defaultdict(lambda: [0, 0.0])
BY_FILE = collections.defaultdict(lambda: [0, 0.0])
_current = ["(collection)"]


def _wrap(owner, name, label):
    original = getattr(owner, name)

    @functools.wraps(original)
    def wrapped(*args, **kwargs):
        t0 = time.perf_counter()
        try:
            return original(*args, **kwargs)
        finally:
            dt = time.perf_counter() - t0
            STATS[label][0] += 1
            STATS[label][1] += dt
            if label == "load_pipeline":
                BY_FILE[_current[0]][0] += 1
                BY_FILE[_current[0]][1] += dt
    setattr(owner, name, wrapped)


def _install():
    import skellytracker.core.pipelines as pipelines
    _wrap(pipelines, "load_pipeline", "load_pipeline")
    _wrap(pipelines, "check_pipeline", "check_pipeline")
    import freemocap.core.tracking.pipeline_runs as runs
    _wrap(runs, "_output_schema", "core _output_schema")


_install()


def pytest_runtest_setup(item):
    _current[0] = item.nodeid.split("::")[0]


def pytest_sessionfinish(session):
    out = os.environ.get("COUNTLOAD_OUT", "countload.json")
    with open(out, "w") as f:
        json.dump({"totals": STATS, "load_pipeline_by_file": dict(sorted(BY_FILE.items(), key=lambda kv: -kv[1][1]))}, f, indent=1)
