# SNA3 — The stop of the server waits 5 s for open requests

**Status:** absorbed into [freemocap/tests/test_server_failure.py](../../tests/test_server_failure.py), 2026-12-09
(owner approved the absorb; PR: pending). It was accepted on 2026-12-08 (owner: approved small repairs of found
faults, Q154).

## Decision

- `_run_application` (`freemocap/__main__.py`) gives `uvicorn.Config` the value `timeout_graceful_shutdown=5`.
- After a stop request, uvicorn waits at most 5 s for open requests and connections. Then it cancels them and
  runs the shutdown of the application: the close of the cameras, the pipelines and the inference service.

## Reason

- Before, the wait had no limit. One request that did not end held the process for ever.
- Observed one time on one Windows system, in a real run of the application with no camera:
  - the server served 9 video range requests of playback;
  - one minute later it got `POST /shutdown`. The port closed. The log ended with "Application shutdown
    requested; notifying the registered signal handler". The line "FreeMoCap API shutting down..." did not
    come;
  - 15 minutes later the process was still alive, with about 1 GB of memory and a GPU context. Its CPU time
    did not grow;
  - two servers of the same day that served no video stopped in about 2 s after the same request.
- The request or connection that did not end is not identified. No stack sampler was installed.
- 5 s is also the wait of the model download manager at a stop
  ([ADR-4YW3](../../../decisions/entries/4YW3-model-file-download-from-the-pipeline-row.md)).

## Consequences

- A response that is longer than 5 s at a stop is cut. A stop request already means that the server must stop.
- `/shutdown` closes the cameras before the wait starts, so the limit does not shorten their close.
- A second stall after the limit is possible and not verified: the stop of the default executor of asyncio,
  or the unload of the GPU libraries at the end of the interpreter.

## Evidence

- `freemocap/tests/test_server_failure.py::test_shutdown_signal_sends_the_exit_notice` checks the value.
- `[NV]`: a stop of the real application after playback, on each system.
