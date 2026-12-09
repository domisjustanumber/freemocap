# Z7EQ — The full benchmark requests the OpenCV checks of skellycam on macOS and Linux only

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#full-benchmark](../../../current-work-plans/02-pipeline/certification.md#full-benchmark),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-07 (user).

## Decision

The full benchmark requests the OpenCV checks of skellycam on macOS and Linux. On Windows it does not request them. On
Windows only the Media Foundation route runs. The start check (quick) never requests them.

`opencv_checks_requested()` in `freemocap/certification.py` is the one definition. It returns `sys.platform != "win32"`.
The full benchmark gives its value as `opencv_checks` to `skellycam.certify_plan("full", ...)` in `_raw_plans` of
`freemocap/api/http/certify/quick_check_router.py`. It gives the same value to `skellycam.certify("full", ...)` in
`run_full_check` of `freemocap/system/certify/start_check.py`. The plan and the run must agree. The quick calls stay
unchanged.

skellycam ADR-V87Y states the option: `opencv_checks` runs the OpenCV block only at the level `full`. At `quick` it has
no effect.

## Reason

The user ruled this on 2026-12-07. The OpenCV route is a known quantity on Windows. One definition stops the plan and the
run from disagreeing about the number of checks.

## Consequences

The behaviour on macOS and Linux is `[NV]` (not verified). This system is Windows. A report of a full benchmark on macOS
or Linux must show the rows `opencv:detect` and `details.opencv`.

## Evidence

The tests in `freemocap/tests/test_full_benchmark.py` check the plan call and the run call for `linux`, `darwin` and
`win32`, with a stand-in for skellycam.
