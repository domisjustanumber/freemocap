# FYW1 — The RTMPose pipeline choice: Default and High res, each one skellytracker pipeline

**Status:** superseded by [77EQ](77EQ-rtmpose-pipeline-choice-and-the-quick-check-runs-default.md), 2026-12-08 (owner; PR: pending).

## Decision

This entry supersedes [ADR-HMA1](HMA1-the-pipeline-file-of-skellytracker-sets-the-whole-body-model.md). It
restates each rule of HMA1 that stays.

1. The realtime settings and the posthoc settings of freemocap-ui show one row "Pipeline" when the detector is
   RTMPose (`rtmpose`). The row has two options: "Default" and "High res". The row is in the shared
   `DetectorSettingRows` of `freemocap-ui/src/components/mocap-setup/detector-setting-rows.tsx`.
2. Each option is exactly one built-in pipeline of skellytracker. `RTMPOSE_PIPELINE_KEYS` in
   `freemocap/core/tracking/pipeline_runs.py`, next to `PIPELINE_KEYS`, is the one map:

   | Option | Wire value | Pipeline key | Version | RTMW size |
   |---|---|---|---|---|
   | Default | `default` | `yolox-rtmw-wholebody@skellytracker` | 2.0.0 | `l-256` |
   | High res | `high_res` | `yolox-rtmw-wholebody-high-res@skellytracker` | 2.0.0 | `l-384` |

   These are the facts of skellytracker commit c383fbed43e595f804d01fa1b02843236d4d86c4.
3. freemocap passes the key and no model and no size. The pipeline file of skellytracker sets each model and its
   size. `load_detector_pipeline` returns the config of `load_pipeline` of the key with no change. Other detectors
   ignore the choice.
4. The wire value and the saved value is the option name: `rtmpose_pipeline` in `CameraNodeConfig` and
   `QuickCheckRequest`, `rtmPosePipeline` in `PosthocMocapPipelineConfig` and in the saved `mocap.config` of the UI.
   The type is `Literal["default", "high_res"]`. pydantic refuses each other value with an error (HTTP 422). A
   setting or a request without the field gets `default`.
5. The choice goes to each place that runs or prepares the RTMPose pipeline: the realtime run (`skeleton_settings`,
   so a change starts the inference again), the posthoc run, and the quick check of one EP and GPU pair. The start
   check, the full benchmark and freemocap `certify()` keep the default pipeline.
6. freemocap accepts and ignores an old model name. This applies to a saved setting, a saved recording configuration
   and an API request that names `rtmw-x-l_256x192`, `rtmw-x-l_384x288` or `rtmw-l-m_256x192`. An old name never
   selects a pipeline: also the old High Res name gives Default. No migration changes a file of a user.
   - `CameraNodeConfig`: `rtmpose_model_name` is in `RETIRED_REALTIME_FIELDS`, so its validator removes it.
   - `PosthocMocapPipelineConfig` and `QuickCheckRequest` have the pydantic default `extra="ignore"`, so pydantic
     drops an old value.
   - freemocap-ui: a saved `mocap.config` in local storage can still hold `rtmPoseModelName`. The slice keeps the
     unknown key, and the request thunk does not send it.
7. A new recording stores the models that ran. `detector_model_name` reads the key and the size of a node from
   `export_pipeline(config, resolved=True)` of the selected pipeline. The tracker source is
   `keypoint_model:<key>-<size>`: `keypoint_model:rtmw-wholebody133-l-256` for Default and
   `keypoint_model:rtmw-wholebody133-l-384` for High res. The box source is `object_detector:yolox-person-m` for
   both. The source definition keeps `rtmpose_pipeline` and the run record of skellytracker (`skellytracker` with
   `pipeline`, whose `pipeline_id` names the pipeline, and `models`).
8. A restart from saved observations (`start_stage` `triangulation`) keeps the saved names. The tracker source name
   comes from the saved 2D keypoint channels of the base run, also for an old name such as
   `keypoint_model:rtmw-x-l_256x192` or `keypoint_model:rtmw-wholebody133-m`. The restart adds no box source.
9. The running mode does not change: realtime runs pass `live` and posthoc runs pass `video` (`RUNNING_MODES`).
   The legacy tracker benchmark (`legacy_tracker_run.py`) does not change.

## Reason

- The owner asked for the choice (Q136). skellytracker commit c383fbed adds the sizes `l-256` and `l-384` to
  `rtmw-wholebody133` 1.1.0, sets the default pipeline to `l-256` (the default model size of freemocap before
  ADR-HMA1) and adds the High res pipeline.
- skellytracker owns the detector recipes and the model choice (root `AGENTS.md`, Project Rules). A pipeline key
  is its public interface.
- The option name is the wire value, not the key:
  - The one map stays in Core. The UI, the saved settings and the API hold no skellytracker key. When skellytracker
    renames a key, one line of Core changes, and each saved setting stays valid.
  - The closed set of two names is the type of the field. Each message and each saved setting is self-describing
    and the server validates it. A key on the wire needs the same closed check against the map, so it is not safer,
    and it is longer.
  - The recording keeps the key all the same: the run record of skellytracker holds `pipeline_id`.
- An old saved name must not select a pipeline: the High res pipeline needs other model files, and the user did
  not choose it. The owner ruled that an old name is ignored.

## Consequences

- Each user gets RTMW-l with a 256x192 input by default. A user can choose High res.
- Each pipeline needs its own RTMW file: about 115 MB (fp16) or 229 MB (fp32).
- When a file is absent, `start_pipeline` raises `MissingDependencyError`, and the inference service records its
  text as the start failure, for both options. freemocap shows no download prompt for model files.
- `[NV]`: both pipelines in a real run on the development system; the High res pipeline on a GPU execution
  provider. skellytracker did not verify the High res pipeline on a GPU EP either.

## Alternatives rejected

- The pipeline key as the wire value. See Reason.
- Map the old High Res name to the High res pipeline. The owner ruled that an old name is ignored.
- A size override of the RTMW node in Core, as before ADR-HMA1: detector knowledge in Core.

## Open work

See [open-work.md](../open-work.md).
