# J8XF — Hands-only realtime pipeline: hand type, names, mapping, pairing and the choice

**Status:** absorbed into
[TRACKER_COMPOSITION_INTEGRATION.md#built-in-pipeline-choices](../../TRACKER_COMPOSITION_INTEGRATION.md#built-in-pipeline-choices),
[freemocap/tests/test_hands_only_pipeline.py](../../freemocap/tests/test_hands_only_pipeline.py),
[freemocap-ui/src/services/server/transport/frame-resolution.test.ts](../../freemocap-ui/src/services/server/transport/frame-resolution.test.ts),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-03 (owner:
yes to the entry, with the two post-hoc guards and the pairing rule).

## Decision

1. The realtime choice `mediapipe_hands` runs the built-in pipeline `mediapipe-hands-tasks@skellytracker` in the
   running mode `live`. It is realtime only. It saves nothing. The posthoc settings do not offer it.
2. freemocap holds its own hand type in `freemocap/core/tracking/tracked_hand.py`: `TrackedHand` (`track_id`,
   `handedness`, `keypoints`) and `HandsStageObservation`, a `StageObservation` with the field `hands`. The stage
   `hands` has `keypoints` None.
3. `observations_from_results` of `freemocap/core/tracking/pipeline_runs.py` makes one `TrackedHand` for each present
   row of the output `hands`. The point names are `{side}_hand/<name>`. A present row must have the side 0 or 1.
   Another side raises `ValueError`, and the run stops with that error. The side is not swapped.
4. `load_hand_only_mapping(side)` of `freemocap/core/tasks/mocap/tracker_mappings.py` takes the entries of that side
   from the shared hand file. The hand wrist `{side}_hand/wrist` is the carpal origin. It replaces the body wrist in
   each CMC estimate. Each hand is one instance of the bundle `left_hand` or `right_hand` (`build_hand_bundles`).
5. The pairing in `freemocap/core/pipeline/realtime/hand_observations.py` must not read a new local track id as a new
   hand. A camera-local id keeps its hand for `HISTORY_FRAMES` (10) frames after it was last seen. A group of views
   with a history keeps its hand first. A group with no history then takes the hand of its side that was seen last
   and is free in this frame. Only when no such hand is in the history, the group gets a new hand.
6. The stream sends one tracker observation for each hand, with `tracker_id` `hand-<n>`, `handedness` and the edges of
   its side as `connection_groups`. A hand with a reconstruction also sends one model instance with the instance id
   `<n>`. The client package reads `handedness` again, and the overlay labels the wrist of each hand.
7. `REMOVED_DETECTORS` of `freemocap-ui/src/store/export-settings-migration.ts` and the refusal in
   `freemocap/core/recording/result_processing/saved_observations.py` keep `mediapipe_hands`. They apply only to
   posthoc settings and saved observations, and neither can hold hands only.

## Reason

- `StageObservation` of skellytracker has no field for hands. A subclass keeps each reader of `stages` working.
- The names with the side keep the two hand models apart. The same names serve the observations, the bundles, the
  overlay and the mapping.
- The hands-only pipeline has no body wrist. The shared hand file takes its CMC origin from the body wrist.
- skellytracker ADR-SP5Q measured 28 to 39 tracks for each camera in 222 frames for one person with small hands. A new
  local id that makes a new hand starts a new scale fit and a new filter at each break.
- A present row with no side has no model. The migration plan states that a present row always has a side, so
  another value is a contract fault.
- Item 10 of the plan lists `REMOVED_DETECTORS` and the refusal. But the realtime choice does not pass through them.
  To remove the value only weakens the fallback of a posthoc setting that cannot hold it.

## Consequences

- Two hands of one side (two people) can swap when both tracks break in the same frame. A position test can repair
  this later (a `shortcut:` comment in `hand_observations.py`).
- Which `associate` parameters give stable hands stays open
  ([open-work.md](../open-work.md)).

## Evidence

- `freemocap/tests/test_hands_only_pipeline.py`: the rows, the refusal, the pairing rule, the mapping and the realtime
  path with fake results on three bound cameras. One real run of the pipeline on an empty image in mode `live`.
- `freemocap/tests/test_hand_reconstruction_contract.py`: two right hands reconstruct at distinct wrists, with two
  instances and two tracker observations.

## Alternatives rejected

- A hand type outside the stage tree: each reader of `stages` must then learn a second form.
- A new hand for each new local id, as the old path did: it fails the rule of the plan on small hands.
- A swap of the side in the mapping: the side is already the true side on an image that is not mirrored.

## Open work

See [open-work.md](../open-work.md).
