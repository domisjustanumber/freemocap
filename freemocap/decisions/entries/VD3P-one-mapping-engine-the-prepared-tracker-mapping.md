# VD3P — One mapping engine: the prepared tracker mapping

**Status:** absorbed into [freemocap/tests/mapping/test_tracker_mapping_batch.py](../../tests/mapping/test_tracker_mapping_batch.py),
2026-12-16 (PR: pending). It was accepted on 2026-12-16 (owner).

## Decision

- `PreparedTrackerMapping` (`freemocap/core/mapping/prepared_tracker_mapping.py`) is the only engine that applies a
  tracker mapping to keypoints. The scalar engine of `freemocap/core/mapping/tracker_mapping.py` is deleted:
  `TrackerMapping.apply`, `TrackerMapping.apply_with_quality`, `_apply_anatomical_offset`, its helpers and
  `MappedLandmarkEvidence`. `CompositeTrackerMapping` also has no `apply` and no `apply_with_quality`.
- `TrackerMapping` only reads, checks and describes a mapping. The four snapshot fields do not change.
- The protocol `KeypointToLandmarkMapping` keeps only `mapping_snapshots` and `directly_measured_landmark_names`.
- `AlignmentEvidence.collect` (`freemocap/core/reconstruction/alignment_evidence.py`) maps all frames in one call of
  `apply_with_quality`. The hydration of each region stays a loop over the frames.
- `map_tracker_frame` (`freemocap/core/mapping/tracker_mapping_batch.py`) maps one frame of named points. The names
  of its input are the tracker axis. `freemocap/tools/generate_tracker_mapping_ratios.py` and the tests use it.
- These behaviours of the prepared engine stay:
  - A point with a coordinate that is not finite is absent. The engine gives no NaN landmark. The scalar engine gave
    a NaN landmark for a NaN point.
  - When a mapped landmark is absent and a tracker point has the same name, an `anatomical_offset` uses the tracker
    point. The scalar engine used a NaN landmark in place of the tracker point.
  - `apply_frame` refuses a name that is not on the axis of the plan. `map_tracker_frame` and `apply` take each name
    on the axis, and ignore the names that the mapping does not read, as the scalar engine did.
  - A weighted entry with a weight sum of 0 or less gives no landmark. A source with weight 0 must be present. This
    is the same as the scalar engine.
  - The output is a new array. The scalar engine gave the input array for a direct entry.
  - Quality: a score of a present point must be finite and in [0, 1], and the quality array must have the shape of
    the points. A point that is not finite is absent, not an error.
- The rule "an `anatomical_offset` names at most one offset axis that is not one of its two frame axes" is checked
  in `_parse_anatomical_offset`, when the mapping is read. Before, the scalar engine checked it at each apply, and the
  prepared engine checked it when a plan was made.

## Reason

- The realtime path and the posthoc path already used the prepared engine. Two engines had two sets of rules for
  absent points, NaN points, unknown names and validation. Only the alignment evidence, the ratios tool and the tests
  used the scalar engine.
- The batch call of the alignment evidence is faster (see Evidence).

## Consequences

- No caller in product code can give a NaN point to the mapping: the realtime path and the posthoc path already used
  the prepared engine, the alignment evidence removes each point below `minimum_quality` (more than 0) and its
  request refuses a non-finite position with a quality more than 0, and the ratios tool uses finite rest positions.
  Thus each changed behaviour in the list above does not change an output that a user sees.
- The tests that compared the two engines now compare the prepared engine with values by hand and with the stored
  values of the scalar engine in `freemocap/tests/mapping/authored_mapping_reference.json`.

## Evidence

- `scripts/VD3P_mapping_baseline.py`, numpy and Python of `uv.lock` on 2026-12-16, one run: the scalar engine of
  commit e0c2dc5e against the prepared engine on 9 mappings (the 3 shipped YAML files, the 2 composites, the 2
  hands-only mappings, a prefixed pass-through and a mapping with zero weights), 4 cases of 40 frames each.
  - Cases with all points, absent points and degenerate frames: the same landmarks are present. The largest position
    difference is 1.7e-13 (inputs of size about 100). The quality is equal.
  - The case with NaN points: in 335 of 360 frames the scalar engine gave one or more NaN landmarks. The prepared
    engine gives no landmark there. In 46 frames of the 4 body mappings the prepared engine gave a finite offset
    landmark where the scalar engine gave NaN (`chin`, `left_canine_tooth_tip`, `right_canine_tooth_tip`,
    `left_ball`, `right_ball`): the offset reads a mapped landmark, for example `head_center`, and the axis of the
    script also had a tracker point of that name.
- `scripts/VD3P_make_reference_fixture.py` wrote the stored values of the scalar engine (commit e0c2dc5e).
- `scripts/VD3P_alignment_baseline.py`: `AlignmentEvidence.collect` on one input of 600 frames, 5 runs after a
  warm-up, the old and the new code in the same exclusive lock, on the system of the author only.
  - Old (per-frame scalar mapping), two runs of 5: median 595.0 ms (571.3 to 665.1) and 647.4 ms (588.1 to 737.9),
    about 1.0 ms/frame.
  - New (one batch call), two runs of 5: median 148.9 ms (143.4 to 171.7) and 180.8 ms (159.6 to 244.3), about
    0.25 to 0.30 ms/frame.
  - The largest difference of the evidence (rotations, origins, contact positions and quality) is 2.8e-14 (mm
    inputs of size about 1700). The missing samples are at the same frames.

## Alternatives rejected

- Keep `TrackerMapping.apply` as a wrapper around the prepared engine. The owner asked for one engine with no
  wrapper that keeps the old rules.
