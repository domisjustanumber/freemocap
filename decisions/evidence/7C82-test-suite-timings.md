# 7C82 — Timings of the Python test suites

The measurements of [ADR-7C82](../entries/7C82-parallel-fast-suite-with-pytest-xdist.md), 2026-12-15.

## Conditions

- Windows 11, Intel i7-14700K (20 cores: 8 P and 12 E, 28 threads), 64 GB.
- Python 3.13.18, pytest 9.1.1, pytest-asyncio 1.4.0, pytest-timeout 2.4.0, pytest-xdist 3.9.0, execnet 2.1.2.
- freemocap: "before" is `229e7fec`; "after" is the branch of this entry. skellytracker: the working checkout at
  `7d83db6b8d2a4f53dca77b958cb95cc543fad020` (it has the sidecar scan cache of its ADR-MH5F and the board pose
  function of its ADR-7Q3R) for all runs.
- Load: the mean CPU load of 5 one-second samples just before the run (typeperf). Another session (skellycam) shares
  the machine. Each timed run held the exclusive machine test lock, so no other test run was active. The flake runs
  held a shared slot.
- Wall: the wall time of the pytest process, with collection and start-up.

## Commands

The fast suite: `python -m pytest freemocap/tests -m "not e2e and not slow" -q -p no:cacheprovider --durations=40`,
with `-n <N>` for a parallel run. The doc checks: `python -m pytest tools/tests -q`. Each through
[7C82_timed_run.sh](../scripts/7C82_timed_run.sh). The raw output is not kept in git.

## Fast suite and doc checks

| Run | Tree | Workers | Load (%) | Wall (s) | Result |
|---|---|---|---|---|---|
| fast 1 | before | 1 | 10.7 | 351.2 | 2193 passed, 19 skipped |
| fast 2 | before | 1 | 6.9 | 357.1 | 2193 passed, 19 skipped |
| tools | before | 1 | 7.8 | 30.9 | 527 passed |
| fast 1 | after | 1 | 8.4 | 304.8 | 2188 passed, 1 skipped |
| fast 2 | after | 1 | 12.2 | 315.7 | 2188 passed, 1 skipped |
| fast 1 | after | auto (20) | 14.3 | 62.4 | 2188 passed, 1 skipped |
| fast 2 | after | auto (20) | 13.0 | 57.6 | 2188 passed, 1 skipped |
| tools | after | 1 | 13.7 | 25.4 | 529 passed |

Before: serial mean 354.2 s, range 351.2 to 357.1 s. After: serial mean 310.3 s, range 304.8 to 315.7 s; `-n auto` mean 60.0 s, range 57.6 to 62.4 s.

An earlier set of after runs, on the tree before the fix of `test_certification_sessions.py`, is not used: serial
306.5 s (load 8.4 %) and 309.8 s (11.0 %; a `uv sync` of the shared environment by another session ran during it),
`-n auto` 63.3 s (7.1 %) and 71.9 s (48.6 %, 1 failed: the race in "Not repeated" of the entry), tools 24.7 s.

The 9 quick-check tests in the 40 slowest of each serial run (call time, before run 1 and after run 1):
46.8 s and 33.7 s. Each one is 1.2 to 1.9 s faster: the spawn child imports the light stand-in module and
`tracker_definitions` loads no pipeline. The other differences are not measured one by one; `log_cli = false`
is one of them (the speed review measured about 20 s in one run).

The 19 skips before are the 18 tests that now have `e2e`, and `test_startup_stream_integration.py`, which needs the
built client SDK. A new worktree does not have it, so it also skips after. 5 tests fewer run after: the deleted
`test_charuco_pose_estimate.py`.

## Worker count

Fast suite, after tree, exclusive lock, 2 runs for each count, in the order 4, 8, 12, auto, then again.

| Workers | Load (%) | Wall (s) | Mean (s) |
|---|---|---|---|
| 4 | 8.6, 9.0 | 95.8, 93.3 | 94.6 |
| 8 | 5.9, 8.8 | 58.7, 59.0 | 58.9 |
| 12 | 6.5, 9.4 | 63.8, 66.9 | 65.4 |
| auto (20) | 8.2, 9.6 | 57.3, 53.7 | 55.5 |

The longest test is 15 to 19 s (`test_start_check.py::test_the_quick_level_runs_its_nine_checks...`). With 8 workers
and more, this test, the start of the workers and the collection in each worker are most of the wall time.

## Flake check

3 runs of the fast suite with `-n 8`, shared slot: 67.8 s (load 12.6 %), 60.2 s (6.9 %), 65.5 s (9.1 %). Each run:
2188 passed, 1 skipped, 0 failed. All runs of the worker-count table also passed.

## skellytracker pipeline loads in the fast suite

One serial run of the before tree with [7C82_count_pipeline_loads.py](../scripts/7C82_count_pipeline_loads.py)
(wall 344.6 s, load 7.1 %). In-process calls only; a spawn child is not counted.

| Call | Calls | Total (s) |
|---|---|---|
| skellytracker `load_pipeline` | 316 | 12.0 |
| skellytracker `check_pipeline` | 274 | 1.6 |
| Core `pipeline_runs._output_schema` (holds a load and a check) | 249 | 9.9 |

The file with the most load time is `test_model_download.py` (14 calls, 1.9 s). Before skellytracker ADR-MH5F, the
speed review measured 316 calls and 124.8 s.

## Import time in a fresh interpreter

[7C82_import_times.sh](../scripts/7C82_import_times.sh), 3 runs each, `python -B`, shared slot.

| Module | Before (s) | After (s) |
|---|---|---|
| `freemocap.core.tracking.tracker_definitions` | 1.47 to 1.48 | 0.33 to 0.34 |
| `freemocap.api.routers` | 3.70 to 3.71 | 3.09 to 3.12 |
| `freemocap.system.certify.checks` (the job module of a certify child) | 2.03 to 2.08 | 1.98 to 2.01 |
| `freemocap.tests.test_quick_check` (the stand-in module of a quick-check child, before) | 3.37 to 3.44 | 2.81 to 2.88 |
| `freemocap.tests.quick_check_stand_ins` (the stand-in module of a quick-check child, after) | — | 0.20 to 0.22 |
| `freemocap.tests.test_full_benchmark` | 2.28 to 2.32 | 2.25 to 2.26 |
| `freemocap.tests.test_start_check` | 2.28 to 2.29 | 2.23 to 2.26 |
| `freemocap.tests.test_crash_record` | 2.19 | 2.14 to 2.17 |
