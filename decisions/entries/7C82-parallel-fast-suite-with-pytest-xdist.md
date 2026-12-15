# 7C82 — The fast suite runs in parallel with pytest-xdist, and its start-up is lighter

**Status:** absorbed into [AGENTS.md#3-install-and-test](../../AGENTS.md#3-install-and-test),
[AGENTS.md#4-project-rules](../../AGENTS.md#4-project-rules), [freemocap/tests/conftest.py](../../freemocap/tests/conftest.py),
2026-12-15 (PR: pending). It was accepted on 2026-12-15 (owner: the new dev dependency, Q37, and the low-risk
speed-ups of the speed review of the Python tests; the worker count by measurement).

## Decision

1. **Parallel fast suite.** The dev group has `pytest-xdist==3.9.0` (with `execnet` 2.1.2). The fast suite runs
   with `-n auto`. The `e2e` and `slow` tests run serially with `-p no:xdist`.
2. **One scratch folder set for each worker.** Under xdist, only a worker (or a run with no workers) sets the scratch
   folders of `freemocap/tests/conftest.py`. The controller does not, because each worker inherits its environment.
3. **No always-skipped test in the fast tier.** A test that needs reference data that no CI job prepares has the
   `e2e` marker. This applies to 18 tests now.
4. **pytest options.** `pyproject.toml` sets `--strict-markers`, `timeout = 120` and `log_cli = false`, and
   registers the marker `integration`.
5. **Lighter start-up.** `tracker_definitions` builds a definition at each call, not at import. The stand-ins of the
   quick-check tests are in `freemocap/tests/quick_check_stand_ins.py`, so a spawn child does not import the app.
6. **Board pose from Tracker.** Calibration takes the board pose from skellytracker's
   `compute_board_pose_from_points` (skellytracker ADR-7Q3R). The local copy `estimate_pose_points` and its test are
   deleted, as the ownership rule of [section 4](../../AGENTS.md#4-project-rules) requires.

## Reason

- The suite waits more than it computes (median CPU load below 20 % in a serial run). Workers use the idle cores.
- A setdefault of an inherited environment variable made all workers share one data folder.
- A test that always skips hides a new skip. The `e2e` tier is where reference data belongs.
- With no timeout, a hung spawn child hangs a local run forever. CI already gives `--timeout=120`.

## Evidence

Machine: Windows 11, Intel i7-14700K (20 cores, 28 threads), 64 GB. Python 3.13.18, pytest 9.1.1, pytest-timeout
2.4.0, pytest-xdist 3.9.0. freemocap base `229e7fec`, skellytracker working checkout at `7d83db6b`. Each timed run had
the machine test lock alone. The scripts are
[7C82_timed_run.sh](../scripts/7C82_timed_run.sh), [7C82_import_times.sh](../scripts/7C82_import_times.sh) and
[7C82_count_pipeline_loads.py](../scripts/7C82_count_pipeline_loads.py). All tables, with each run, the load and the
spread: [evidence/7C82-test-suite-timings.md](../evidence/7C82-test-suite-timings.md).

| Run | Before (s) | After (s) |
|---|---|---|
| Fast suite, serial, 2 runs | 354.2 (351.2 to 357.1) | 310.3 (304.8 to 315.7) |
| Fast suite, `-n auto` (20 workers), 2 runs | not possible | 60.0 (57.6 to 62.4) |
| `tools/tests`, 1 run | 30.9 | 25.4 |

- Worker count, 2 runs each: `-n 4` 94.6 s, `-n 8` 58.9 s, `-n 12` 65.4 s, `-n auto` 55.5 s.
- Flake check: 3 runs with `-n 8`, 0 failures. One later `-n auto` run, at 48.6 % load, failed
  `test_an_abandon_ends_the_session_as_a_cancel_does...[False]` of `test_certification_sessions.py`. Its fix is in
  "Not repeated". With the fix: 10 of 10 runs of that file with `-n 4`, and the after runs, passed.
- The 9 quick-check tests in the 40 slowest: 46.8 s before, 33.7 s after (item 5).
- skellytracker `load_pipeline` in the serial fast suite: 316 calls, 12.0 s in total (the speed review measured
  124.8 s before skellytracker ADR-MH5F). Core `_output_schema`: 249 calls, 9.9 s. A Core schema cache can save at
  most these 12 s of a serial run.

## Alternatives rejected

- **A Core cache of the pipeline schema.** Not done: the owner decides it. The number above is for that decision.
- **Module-scoped bundles and recording fixtures.** The pipeline loads that they would share now cost 12 s for the
  whole suite. The bundle holds mutable parts (a `dict` of segment masses), so a shared one is not safe.
- **Stand-ins of the other certify test files in light modules.** Their test modules import only 0.2 to 0.3 s more
  than the job module that the child imports anyway.
- **`-n 8`.** 3.4 s slower than `-n auto` on this machine, and it does not adapt to the core count of other machines.

## Not repeated

- A test must not set its cancel before its spawn child runs. The product gives the child `STOP_GRACE_SECONDS`
  (1.5 s) to end itself. Under load a child can still import after that time, and is then killed. The stand-in
  session child of `test_certification_sessions.py` now writes a `ready` file, and the tests cancel after it.

- `tools/tests/test_references_repo.py` is kit text (`[kit.hashes]` of `kit.toml`). A local change of its loop
  fails `kit_sync.py check`. Its speed-up goes to the kit as a request.
