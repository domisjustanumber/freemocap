# HMA1 — The pipeline file of skellytracker sets the whole-body model; freemocap offers no model choice

**Status:** superseded by [FYW1](FYW1-rtmpose-pipeline-choice-default-and-high-res.md), 2026-12-08 (owner; PR: pending).

## Decision

1. freemocap passes no model and no size to a skellytracker pipeline. The pipeline file of skellytracker sets each
   model and its size. For RTMPose, this is the built-in pipeline `yolox-rtmw-wholebody@skellytracker`.
   `load_detector_pipeline` in `freemocap/core/tracking/pipeline_runs.py` returns the config of
   `load_pipeline` with no change. `RTMW_SIZES` and the size override are removed.
2. The realtime settings and the posthoc settings of freemocap-ui offer no model choice. The choices "Default",
   "High Res" and "Fast" are removed. The UI does not send `rtmPoseModelName` or `rtmpose_model_name`.
3. freemocap accepts and ignores an old model name. This applies to a saved setting, a saved recording configuration
   and an API request that names `rtmw-x-l_256x192`, `rtmw-x-l_384x288` or `rtmw-l-m_256x192`. Nothing that a user
   saved must fail to load. There is no migration that changes a file of a user.
   - `CameraNodeConfig` has `extra='forbid'`. `rtmpose_model_name` is in `RETIRED_REALTIME_FIELDS`, so its
     validator removes the field before the check.
   - `PosthocMocapPipelineConfig` and `QuickCheckRequest` have the pydantic default `extra="ignore"`. The field is
     removed from the two models, so pydantic drops an old value.
   - freemocap-ui: a saved `mocap.config` in local storage can still hold `rtmPoseModelName`. The slice keeps the
     unknown key, and the request thunk does not send it.
4. A new recording stores the models that ran. `detector_model_name` in `pipeline_runs.py` reads the key and the
   size of a node from `export_pipeline(config, resolved=True)` of skellytracker. The tracker source is
   `keypoint_model:<key>-<size>`, for example `keypoint_model:rtmw-wholebody133-m`. The box source is
   `object_detector:<key>-<size>`, for example `object_detector:yolox-person-m`. The source definition keeps the
   run record of skellytracker as before (`skellytracker` with `pipeline` and `models`).
5. A restart from saved observations (`start_stage` `triangulation`) keeps the saved names. The tracker source
   name comes from the saved 2D keypoint channels of the base run in the recording file, also for an old name such as
   `keypoint_model:rtmw-x-l_256x192`.
   The restart adds no box source. The reader of old recordings does not change.
6. The running mode does not change: realtime runs pass `live` and posthoc runs pass `video` (`RUNNING_MODES`).
   freemocap sets no node parameter for each mode.

## Reason

- The owner ruled that freemocap must only use the new pipeline configs.
- skellytracker commit e23810b5 lands the sidecars of `rtmw-wholebody133` and `yolox-person` with one size, `m`.
  The cause is OpenMMLab-Exporter ADR-M007, as the skellytracker session reported it. A size override of `l-256`
  or `l-384` now fails with `ValueError` at the load. The default setting of freemocap gave `l-256`, so RTMPose
  did not start in realtime, in posthoc and in the start check.
- skellytracker owns the detector recipes and the model choice (root `AGENTS.md`, Project Rules). A size table in
  freemocap is detector knowledge in Core.
- A recording must name the model that measured the points. An old setting name would name a model that did not run.

## Consequences

- Each user gets RTMW-m (256x192). There is no "High Res" choice for now.
- No measured comparison of RTMW-m against the former default RTMW-l exists `[NV]`.
- The legacy tracker benchmark (`legacy_tracker_run.py`) does not change. It loads the old skellytracker 1 files
  from the model cache of skellytracker. It never downloads. A system without these cached files refuses the run.

## Alternatives rejected

- Map the three old names to `m`. This keeps a model choice that has no effect.
- Keep `rtmpose_model_name` as a deprecated field with no effect. The name then goes into new recordings and
  requests, and it names a model that did not run.

## Open work

See [open-work.md](../open-work.md).
