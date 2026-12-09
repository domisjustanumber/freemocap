# V7Y4 — The user's text when model files are absent at the start of a run

**Status:** absorbed into [freemocap/tests/test_pipeline_runs.py](../../freemocap/tests/test_pipeline_runs.py),
[freemocap/tests/test_inference_service.py](../../freemocap/tests/test_inference_service.py),
[freemocap/tests/test_realtime_lifecycle.py](../../freemocap/tests/test_realtime_lifecycle.py),
[freemocap/tests/test_application_graph.py](../../freemocap/tests/test_application_graph.py), 2026-12-09 (the owner
asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner, Q155).

## Decision

1. When a run cannot start because an ONNX file of its pipeline is not on this system, freemocap shows its own text:
   "Model files not on this system. Download them in the Pipeline row of the settings." This applies to realtime and
   posthoc, and to each pipeline choice.
2. **One place.** `start_detector_run` (`freemocap/core/tracking/pipeline_runs.py`) catches `MissingDependencyError`
   of `skellytracker.core.errors` from `start_pipeline`. When its `extra` is None (absent files), it raises
   `ModelFilesAbsentError` with the text `MODEL_FILES_ABSENT`. The skellytracker error is its `__cause__`. The server
   log keeps the file names. A missing extra stays the skellytracker error.
3. The error type selects the text. No code reads the text of a skellytracker error.
4. **Realtime.** The inference service records the message of the error as the startup error, and keeps the error
   (`startup_failure`). `RealtimePipeline.failure` gives the message of a `ModelFilesAbsentError` in place of the exit
   code of the inference node. The UI shows the `error` of `realtime_pipelines` as it is.
5. **Posthoc.** `execute_recording_graph` keeps each failure error in `failure_errors`. `run_application_graph` raises
   its `RuntimeError` from the `ModelFilesAbsentError` of a node. `_run_mocap_pipeline` gives the failed stage the
   message of that cause, with no prefix. Each other failure keeps its type and its full text.
6. The banner gets no button and no link.

## Reason

- The owner decided it (Q155). The developer text of skellytracker names a rule id, an API name and operation names. It
  tells a user nothing ([ADR-NG3E](NG3E-user-facing-wording-of-certification.md)).
- The Pipeline row already offers the download ([ADR-4YW3](4YW3-model-file-download-from-the-pipeline-row.md)).
- Each run of realtime and posthoc starts in `start_detector_run`. One conversion there reaches each path.

## Consequences

- The certify paths check `models-missing` before a start (`_models_missing` of `freemocap/certification.py`). Their
  answers do not change.
- `[NV]`: the text in the real app, for realtime and posthoc.

## Open work

See [open-work.md](../open-work.md).
