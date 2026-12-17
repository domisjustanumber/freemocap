"""The prepared mapping is the one mapping engine of freemocap (ADR-VD3P).

The rules:
- `PreparedTrackerMapping` applies a `TrackerMapping` or a `CompositeTrackerMapping` to keypoints. No other engine
  does. `TrackerMapping` only reads, checks and describes a mapping. The protocol `KeypointToLandmarkMapping` has
  only `mapping_snapshots` and `directly_measured_landmark_names`.
- The callers use it: the realtime path, the posthoc path, the alignment evidence (one call for all frames), the
  ratios tool and the tests. `map_tracker_frame` maps one frame of named points. The names of its input are the
  tracker axis.
- A point that is not on the tracker axis, or that has a coordinate that is not finite, is absent. A landmark that
  needs an absent point is absent. The engine never gives a NaN landmark.
- When a mapped landmark is absent and a tracker point has the same name, an `anatomical_offset` uses the tracker
  point.
- A weighted entry with a weight sum of 0 or less gives no landmark. A source with weight 0 must still be present.
- `apply_frame` refuses a name that is not on the axis of the plan. `apply` and `map_tracker_frame` ignore a name on
  the axis that the mapping does not read.
- The engine gives new arrays. It does not give a view of the input.
- Quality: a score of a present point must be finite and in [0, 1]. The quality array must have the shape of the
  points.
- An `anatomical_offset` can name at most one offset axis that is not one of its two frame axes. The parse of the
  mapping checks this rule.
- On the shipped mappings the engine agrees with the stored values of the old scalar engine
  (`authored_mapping_reference.json`) to `rtol=1e-12, atol=1e-10`, and the quality is equal.
"""

import json
from pathlib import Path

import numpy as np
import pytest

from freemocap.core.mapping.composite_tracker_mapping import CompositeTrackerMapping
from freemocap.core.mapping.mapping_paths import STANDARD_HUMAN_MAPPINGS
from freemocap.core.mapping.prepared_tracker_mapping import PreparedTrackerMapping
from freemocap.core.mapping.tracker_mapping import TrackerMapping
from freemocap.core.mapping.tracker_mapping_batch import map_tracker_batch, map_tracker_frame

MAPPINGS = sorted(set(STANDARD_HUMAN_MAPPINGS["rtmpose"] + STANDARD_HUMAN_MAPPINGS["mediapipe"]))
REFERENCE = json.loads(Path(__file__).with_name("authored_mapping_reference.json").read_text(encoding="utf-8"))


def axis(mapping):
    """Every name the mapping reads, the reference lengths included.

    A mapped landmark that an offset reads (for example `head_center`) is also a point of this axis. Thus the tests
    also use the fall-back from an absent landmark to the tracker point of the same name.
    """
    return tuple(sorted(mapping._referenced_tracker_names()))


def affine_rules(mapping, names):
    """The weights of each copy, mean and weighted mean, by hand from the authored entries."""
    rules = {}
    for part in getattr(mapping, "mappings", (mapping,)):
        if part.is_passthrough:
            rules |= {part._strip_prefix(n): {n: 1.0} for n in names
                      if part._strip_prefix(n) in part._passthrough_landmark_names}
            continue
        for landmark, entry in part._entries.items():
            if isinstance(entry, str):
                entry = (entry,)
            weights = entry if isinstance(entry, dict) else dict.fromkeys(entry, 1.0)
            rules[landmark] = {part._prefix + source: weight for source, weight in weights.items()}
    return rules


def compare(mapping, names, values):
    prepared = PreparedTrackerMapping.prepare(mapping, tracker_names=names)
    batch = prepared.apply(tracker_names=names, positions=values)
    original = map_tracker_batch(mapping, tracker_names=names, positions=values)
    assert batch.landmark_names == original.landmark_names
    np.testing.assert_array_equal(batch.present, original.present)
    np.testing.assert_allclose(batch.positions, original.positions, rtol=1e-12, atol=1e-10)
    np.testing.assert_array_equal(batch.present, np.isfinite(batch.positions).all(axis=-1))

    columns = {name: index for index, name in enumerate(names)}
    finite = np.isfinite(values).all(axis=-1)
    for landmark, weights in affine_rules(mapping, names).items():
        total = sum(weights.values())
        if not set(weights) <= set(columns) or total <= 0:
            assert landmark not in batch.landmark_names
            continue
        sources = [columns[name] for name in weights]
        column = batch.landmark_names.index(landmark)
        present = finite[:, sources].all(axis=1)
        np.testing.assert_array_equal(batch.present[:, column], present, err_msg=landmark)
        expected = np.einsum("fsc,s->fc", values[:, sources], np.array(list(weights.values()))) / total
        np.testing.assert_allclose(
            batch.positions[present, column], expected[present], rtol=1e-12, atol=1e-10, err_msg=landmark
        )
    return batch


@pytest.mark.parametrize("path", MAPPINGS, ids=lambda p: p.stem)
def test_authored_mappings_match_stored_scalar_values(path):
    mapping = TrackerMapping.from_yaml(path)
    names = axis(mapping)
    plan = PreparedTrackerMapping.prepare(mapping, tracker_names=names)
    index = np.arange(len(names))
    for frame, expected in enumerate(REFERENCE[path.stem]):
        # The formula of the stored inputs. Frame 1 has each fifth point absent. Frame 2 has all points at zero.
        points = 100.0 * np.sin(1.3 * index[:, None] + 0.7 * np.arange(3)[None, :] + 2.1 * frame)
        scores = 0.05 + 0.45 * (1.0 + np.sin(2.9 * index + 1.1 * frame))
        if frame == 1:
            points[index % 5 == 0] = np.nan
        if frame == 2:
            points[:] = 0.0
        output = plan.apply_with_quality(tracker_names=names, positions=points[None], quality=scores[None])
        actual = {name: i for i, name in enumerate(output.landmark_names) if output.present[0, i]}
        assert actual.keys() == expected["landmarks"].keys()
        for name, column in actual.items():
            np.testing.assert_allclose(
                output.positions[0, column], expected["landmarks"][name], rtol=1e-12, atol=1e-10, err_msg=name
            )
            assert output.quality[0, column] == expected["quality"][name], name
    assert set(mapping._anatomical_offsets) <= REFERENCE[path.stem][0]["landmarks"].keys()


@pytest.mark.parametrize("path", MAPPINGS, ids=lambda p: p.stem)
@pytest.mark.parametrize("missing", [False, True])
def test_authored_mappings(path, missing):
    mapping = TrackerMapping.from_yaml(path)
    names = axis(mapping)
    values = np.random.default_rng(72).normal(size=(100, len(names), 3)) * 100
    if missing:
        values[::7] = np.nan
        values[1::3, ::5] = np.nan
        values[2::11] = 0  # degenerate axes and zero reference lengths
    batch = compare(mapping, names, values)
    offsets = [batch.landmark_names.index(name) for name in mapping._anatomical_offsets]
    assert offsets
    if missing:
        assert not batch.present[7].any()
        assert not batch.present[2::11][:, offsets].any()
        assert batch.present[2::11].any()
    else:
        # A random frame can have near-parallel frame axes (one of 1300 offsets of the RTMW body file).
        assert batch.present[:, offsets].mean() > 0.95


def test_affine_prefix_and_composite():
    mapping = CompositeTrackerMapping(
        (
            TrackerMapping(
                entries={"a": "x", "b": ["x", "y"], "c": {"x": 2.0, "y": -1.0}},
                prefix="body:",
            ),
            TrackerMapping(
                entries={},
                known_tracker_keypoints={"board:z"},
                prefix="board:",
                passthrough_keypoints_as_landmarks=True,
            ),
        )
    )
    values = np.arange(90, dtype=float).reshape(10, 3, 3)
    values[1, 0, 1] = np.nan
    batch = compare(mapping, ("body:x", "body:y", "board:z"), values)
    assert batch.landmark_names == ("a", "b", "c", "z")
    np.testing.assert_array_equal(batch.positions[0], [[0, 1, 2], [1.5, 2.5, 3.5], [-3, -2, -1], [6, 7, 8]])
    np.testing.assert_array_equal(batch.present[1], [False, False, False, True])


def test_invalid_axes_and_empty_recording():
    mapping = TrackerMapping(entries={"a": "x"})
    with pytest.raises(ValueError):
        map_tracker_batch(
            mapping, tracker_names=("x", "x"), positions=np.zeros((2, 2, 3))
        )
    with pytest.raises(ValueError):
        map_tracker_batch(mapping, tracker_names=("x",), positions=np.zeros((2, 3)))
    assert map_tracker_batch(
        mapping, tracker_names=("x",), positions=np.empty((0, 1, 3))
    ).positions.shape == (0, 1, 3)
    assert map_tracker_batch(
        mapping, tracker_names=(), positions=np.empty((2, 0, 3))
    ).positions.shape == (2, 0, 3)


def test_prepared_mapping_reuse_and_invalidation():
    mapping = TrackerMapping(entries={"a": "x", "b": ["x", "y"]})
    names = ("x", "y")
    plan = PreparedTrackerMapping.prepare(mapping, tracker_names=names)
    assert (
        plan.fingerprint
        == PreparedTrackerMapping.prepare(mapping, tracker_names=names).fingerprint
    )
    changed = PreparedTrackerMapping.prepare(
        TrackerMapping(entries={"a": "y"}), tracker_names=names
    )
    assert changed.fingerprint != plan.fingerprint
    with pytest.raises(ValueError, match="axis changed"):
        plan.apply(tracker_names=("y", "x"), positions=np.zeros((1, 2, 3)))

    def unexpected():
        raise AssertionError("Definitions must not be read during frame processing")

    mapping.mapping_snapshots = unexpected
    first = plan.apply(tracker_names=names, positions=np.ones((1, 2, 3)))
    preserved = first.positions.copy()
    missing = np.ones((1, 2, 3))
    missing[:, 1] = np.nan
    second = plan.apply(tracker_names=names, positions=missing)
    np.testing.assert_array_equal(second.present, [[True, False]])
    np.testing.assert_array_equal(first.positions, preserved)
    third = plan.apply(tracker_names=names, positions=np.ones((1, 2, 3)) * 4)
    np.testing.assert_array_equal(third.positions, np.ones((1, 2, 3)) * 4)
    assert not np.shares_memory(first.positions, third.positions)
    with pytest.raises(ValueError):
        plan.components[0].affine[0].sources[0, 0] = 1


def test_prepared_empty_frames():
    mapping = TrackerMapping.from_yaml(MAPPINGS[0])
    names = tuple(dict.fromkeys(mapping.tracker_names))
    plan = PreparedTrackerMapping.prepare(mapping, tracker_names=names)
    output = plan.apply(tracker_names=names, positions=np.empty((0, len(names), 3)))
    assert output.positions.shape == (0, len(plan.landmark_names), 3)


@pytest.mark.parametrize("detector", ["rtmpose", "mediapipe"])
def test_wholebody_schema_and_composed_mapping(detector):
    from freemocap.core.tasks.mocap.tracker_mappings import tracker_keypoint_names

    # The point names are those of the skellytracker run; the mappings are freemocap's.
    mapping = CompositeTrackerMapping(
        tuple(TrackerMapping.from_yaml(path) for path in STANDARD_HUMAN_MAPPINGS[detector])
    )
    names = tracker_keypoint_names(detector)
    # Every tracker name of the mapping is a point of the run, or a landmark that the mapping itself defines.
    referenced = {name for part in mapping.mappings for name in part.tracker_names}
    landmarks = {name for part in mapping.mappings for name in part.landmark_names}
    assert referenced - landmarks <= set(names)
    values = np.random.default_rng(8).normal(size=(12, len(names), 3)) * 100
    values[1, ::3] = np.nan
    values[2] = np.nan
    compare(mapping, names, values)


@pytest.mark.parametrize("count", [36, 92, 478])
def test_dense_passthrough_markers(count):
    names = tuple(f"point_{index}" for index in range(count))
    mapping = TrackerMapping(
        entries={},
        known_tracker_keypoints=set(names),
        passthrough_keypoints_as_landmarks=True,
    )
    values = np.random.default_rng(9).normal(size=(4, count, 3))
    values[1, ::2] = np.nan
    compare(mapping, names, values)


def test_prepared_frame_interface():
    mapping = TrackerMapping(entries={"a": "x", "b": ["x", "y"]})
    plan = PreparedTrackerMapping.prepare(mapping, tracker_names=("x", "y"))
    for points, expected in (
        ({}, {}),
        ({"x": np.ones(3)}, {"a": np.ones(3)}),
        ({"y": np.zeros(3), "x": np.ones(3)}, {"a": np.ones(3), "b": np.full(3, 0.5)}),
    ):
        actual = plan.apply_frame(tracker_positions=points)
        assert actual.keys() == expected.keys()
        for name in expected:
            np.testing.assert_array_equal(actual[name], expected[name])
    with pytest.raises(ValueError, match="axis changed"):
        plan.apply_frame(tracker_positions={"z": np.ones(3)})
    with pytest.raises(ValueError, match="three coordinates"):
        plan.apply_frame(tracker_positions={"x": np.ones(2)})


def test_configuration_replacement():
    original = TrackerMapping(entries={"a": "x"})
    old = PreparedTrackerMapping.prepare(original, tracker_names=("x", "y"))
    changed = PreparedTrackerMapping.prepare(
        TrackerMapping(entries={"a": "y"}), tracker_names=("x", "y")
    )
    points = {"x": np.ones(3), "y": np.ones(3) * 7}
    np.testing.assert_array_equal(
        old.apply_frame(tracker_positions=points)["a"], np.ones(3)
    )
    np.testing.assert_array_equal(
        changed.apply_frame(tracker_positions=points)["a"], np.ones(3) * 7
    )
    assert old.fingerprint != changed.fingerprint
    reordered = PreparedTrackerMapping.prepare(original, tracker_names=("y", "x"))
    assert reordered.fingerprint != old.fingerprint
    np.testing.assert_array_equal(
        reordered.apply_frame(tracker_positions=points)["a"], np.ones(3)
    )
    boards = [
        PreparedTrackerMapping.prepare(
            TrackerMapping(
                entries={},
                known_tracker_keypoints={f"p{i}" for i in range(n)},
                passthrough_keypoints_as_landmarks=True,
            ),
            tracker_names=tuple(f"p{i}" for i in range(n)),
        )
        for n in (36, 92)
    ]
    assert boards[0].fingerprint != boards[1].fingerprint
    assert len(boards[1].landmark_names) == 92
    detector_plans = [
        PreparedTrackerMapping.prepare(
            TrackerMapping.from_yaml(path),
            tracker_names=tuple(
                dict.fromkeys(TrackerMapping.from_yaml(path).tracker_names)
            ),
        )
        for path in MAPPINGS
    ]
    assert len({plan.fingerprint for plan in detector_plans}) == len(MAPPINGS)


@pytest.mark.parametrize("path", MAPPINGS, ids=lambda p: p.stem)
def test_prepared_quality(path):
    mapping = TrackerMapping.from_yaml(path)
    names = axis(mapping)
    plan = PreparedTrackerMapping.prepare(mapping, tracker_names=names)
    rng = np.random.default_rng(77)
    points = rng.normal(size=(20, len(names), 3)) * 100
    points[::3, ::5] = np.nan
    scores = rng.uniform(size=points.shape[:2])
    output = plan.apply_with_quality(
        tracker_names=names, positions=points, quality=scores
    )
    columns = {name: index for index, name in enumerate(names)}
    finite = np.isfinite(points).all(axis=-1)
    np.testing.assert_array_equal(np.isfinite(output.quality), output.present)
    for landmark, weights in affine_rules(mapping, names).items():
        column = output.landmark_names.index(landmark)
        sources = [columns[name] for name in weights]
        expected = np.where(finite[:, sources].all(axis=1), scores[:, sources].min(axis=1), np.nan)
        np.testing.assert_array_equal(output.quality[:, column], expected, err_msg=landmark)
    assert np.isfinite(output.quality[:, [output.landmark_names.index(n) for n in mapping._anatomical_offsets]]).any()
    with pytest.raises(ValueError, match="Quality must match"):
        plan.apply_with_quality(
            tracker_names=names, positions=points, quality=scores[:1]
        )
    with pytest.raises(ValueError, match="source quality"):
        plan.apply_with_quality(
            tracker_names=names, positions=points, quality=np.full_like(scores, 2)
        )


@pytest.mark.parametrize("path", MAPPINGS, ids=lambda p: p.stem)
def test_prepared_chunks_and_concurrent_calls(path):
    from concurrent.futures import ThreadPoolExecutor

    mapping = TrackerMapping.from_yaml(path)
    names = tuple(dict.fromkeys(mapping.tracker_names))
    plan = PreparedTrackerMapping.prepare(mapping, tracker_names=names)
    points = np.random.default_rng(55).normal(size=(17, len(names), 3))
    points[::4, ::3] = np.nan
    scores = np.full(points.shape[:2], 0.8)
    expected = plan.apply_with_quality(
        tracker_names=names, positions=points, quality=scores
    )

    def run(bounds):
        start, stop = bounds
        return plan.apply_with_quality(
            tracker_names=names,
            positions=points[start:stop],
            quality=scores[start:stop],
        )

    for size in (1, 3, 8):
        bounds = [
            (start, min(start + size, len(points)))
            for start in range(0, len(points), size)
        ]
        with ThreadPoolExecutor(max_workers=4) as pool:
            results = list(pool.map(run, bounds))
        np.testing.assert_allclose(
            np.concatenate([r.positions for r in results]),
            expected.positions,
            rtol=1e-12,
            atol=1e-10,
        )
        np.testing.assert_array_equal(
            np.concatenate([r.present for r in results]), expected.present
        )
        np.testing.assert_array_equal(
            np.concatenate([r.quality for r in results]), expected.quality
        )
        assert not np.shares_memory(results[0].positions, expected.positions)


def test_quality_composite_and_passthrough():
    mapping = CompositeTrackerMapping(
        (
            TrackerMapping(entries={"mid": ["x", "y"]}),
            TrackerMapping(
                entries={},
                known_tracker_keypoints={"z"},
                passthrough_keypoints_as_landmarks=True,
            ),
        )
    )
    plan = PreparedTrackerMapping.prepare(mapping, tracker_names=("x", "y", "z"))
    points = np.ones((2, 3, 3))
    points[1, 0] = np.nan
    scores = np.array([[0.5, 0.2, 0.9], [np.nan, 0.2, 0.9]])
    result = plan.apply_with_quality(
        tracker_names=plan.tracker_names, positions=points, quality=scores
    )
    np.testing.assert_array_equal(result.quality, [[0.2, 0.9], [np.nan, 0.9]])


def test_zero_weights_nan_points_and_unknown_names():
    mapping = TrackerMapping(entries={"z1": {"a": 1.0, "b": 0.0}, "z2": {"a": 0.0, "b": 0.0}, "z3": {"a": 1.0, "b": -1.0}})
    assert map_tracker_frame(mapping, tracker_positions={"a": np.ones(3), "b": np.full(3, 5.0)}).keys() == {"z1"}
    np.testing.assert_array_equal(
        map_tracker_frame(mapping, tracker_positions={"a": np.ones(3), "b": np.full(3, 5.0)})["z1"], np.ones(3)
    )
    # A source with weight 0 must still be present, and a NaN point is absent: no NaN landmark.
    assert map_tracker_frame(mapping, tracker_positions={"a": np.ones(3)}) == {}
    assert map_tracker_frame(mapping, tracker_positions={"a": np.ones(3), "b": np.array([1.0, np.nan, 1.0])}) == {}
    # A name that the mapping does not read is ignored, and the output is not a view of the input.
    point = np.ones(3)
    direct = TrackerMapping(entries={"d": "a"})
    result = map_tracker_frame(direct, tracker_positions={"a": point, "unused": np.zeros(3)})
    assert result.keys() == {"d"}
    assert not np.shares_memory(result["d"], point)


def test_offset_axis_rule_is_checked_at_parse():
    entry = {
        "form": "anatomical_offset", "origin": ["a"],
        "frame": {"x": {"from": "a", "to": "b", "kind": "exact"}, "y": {"from": "a", "to": "c", "kind": "approximate"}},
        "offset": {"p": 0.1, "q": 0.2}, "reference_length": {"from": "a", "to": "b"},
    }
    with pytest.raises(ValueError, match="at most one"):
        TrackerMapping(entries={"o": entry})
