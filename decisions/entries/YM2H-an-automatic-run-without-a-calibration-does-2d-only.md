# YM2H — An automatic run without a calibration does 2D tracking only

**Status:** absorbed into [current-work-plans/02-pipeline/posthoc-rebuild.md#execution-request-and-planning](../../current-work-plans/02-pipeline/posthoc-rebuild.md#execution-request-and-planning),
[freemocap-ui/e2e/auto-process-without-calibration.spec.ts](../../freemocap-ui/e2e/auto-process-without-calibration.spec.ts),
2026-12-14 (PR: pending). It was accepted on 2026-12-10 (owner, Q337; confirmed on 2026-12-14).

## Decision

1. `PosthocMocapPipelineConfig` has the field `skip_3d_without_calibration` (`skip3dWithoutCalibration`), default
   `false`. "Auto Process Mocap" sends it as `true`. An explicit Process click does not send it.
2. The server decides if a calibration exists. When the field is `true`, the run starts at `observations`, and
   `calibration_toml_path` names no file, the server sets `stop_stage` to `observations`. The run does the 2D tracking
   and saves it. It does no 3D step, no export and no Blender scene.
3. The server still refuses an explicit request for 3D with no calibration file.
4. The plan of the task carries both fields. The app shows the neutral line "Recorded. 3D processing needs a
   calibration first." while the newest run or calibration of the active recording is such a run. The line has no
   dismiss. It goes when the task snapshot changes this, with another active recording and with a new server.

## Reason

The automatic run is on by default. Before, a recording with no calibration gave a red banner with developer words, and
the recording got no 2D data. The person did nothing wrong.

## Consequences

- The person can process the recording later with a calibration. The saved 2D data can then be the start.
- `[NV]`: a real recording with cameras.

## Evidence

- `freemocap/tests/test_application_graph.py` and `freemocap/tests/test_recording_metadata_preflight.py`: the decision of
  the server.
- `freemocap-ui/e2e/auto-process-without-calibration.spec.ts`: the request, the line and its end.

## Alternatives rejected

- The app does not send the request when it knows no calibration: the app then decides from its own guess, and the
  recording gets no 2D data.
- The server ends each run after 2D when the file is absent: an explicit 3D request would then lose its 3D steps
  silently.
