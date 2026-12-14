# 8WAZ — A Blender export without 3D data is refused at once

**Status:** absorbed into [freemocap/tests/test_recording_exports_api.py](../../freemocap/tests/test_recording_exports_api.py),
[freemocap-ui/e2e/processing-inputs-lock.spec.ts](../../freemocap-ui/e2e/processing-inputs-lock.spec.ts),
2026-12-14 (PR: pending). It was accepted on 2026-12-10 (owner, Q338; confirmed on 2026-12-14).

## Decision

1. `has_3d_data` of `freemocap/core/pipeline/posthoc/saved_stage_processing.py` decides if a Blender export has 3D data.
   It is true when the run has a `LANDMARKS_3D` channel, or when the recording has the files of the legacy NPY route.
2. The server refuses a Blender export with no 3D data before it makes a task. The answer is HTTP 409 with the words
   "Needs 3D data: process the recording with a calibration first".
3. The stage inventory (`GET /recordings/{id}/stages`) has the field `has_3d_data` for the selected run. An export from
   the app takes that run.
4. While the field is false, the app disables "Export recording" in the Mocap processing window and shows the same words
   as the reason. While the app has no inventory, the button is free and the server decides.

## Reason

Before, such an export started Blender and failed after about 13 s with Python text.

## Consequences

- The button "Process Recording with Blender" of `BlenderSection.tsx` stays free. That page reads no inventory. The
  person then sees the refusal of the server.
- `[NV]`: the real app with a 2D-only run.

## Evidence

- `freemocap/tests/test_recording_exports_api.py`: the refusal for a 2D-only run and for a recording with no run.
- `freemocap/tests/test_saved_spatial_graph.py`: the field after each range of stages.
- `freemocap-ui/e2e/processing-inputs-lock.spec.ts`: the button and its reason.

## Alternatives rejected

- Find the 3D data from the `stages` in the app: a legacy recording with no Parquet has no run in the inventory, and its
  export works.
