"""Mapping quality follows all required measurement dependencies."""

import numpy as np
import pytest

from freemocap.core.mapping.composite_tracker_mapping import CompositeTrackerMapping
from freemocap.core.mapping.prepared_tracker_mapping import PreparedTrackerMapping
from freemocap.core.mapping.tracker_mapping import TrackerMapping


def mapped(mapping, positions, quality):
    """One frame through the prepared engine: the present landmarks, with their positions and quality."""
    names = tuple(positions)
    output = PreparedTrackerMapping.prepare(mapping, tracker_names=names).apply_with_quality(
        tracker_names=names,
        positions=np.array([[positions[name] for name in names]], dtype=float),
        quality=np.array([[quality[name] for name in names]], dtype=float),
    )
    present = {name: index for index, name in enumerate(output.landmark_names) if output.present[0, index]}
    return (
        {name: output.positions[0, index] for name, index in present.items()},
        {name: float(output.quality[0, index]) for name, index in present.items()},
    )


def test_convex_mapping_does_not_average_away_poor_evidence() -> None:
    mapping = TrackerMapping(entries={"direct": "a", "center": ["a", "b"], "weighted": {"a": 0.9, "b": 0.1}})
    positions = {"a": np.zeros(3), "b": np.ones(3)}
    result, quality = mapped(mapping, positions, {"a": 0.9, "b": 0.2})
    assert quality == {"direct": 0.9, "center": 0.2, "weighted": 0.2}
    np.testing.assert_array_equal(result["direct"], np.zeros(3))
    np.testing.assert_allclose(result["center"], np.full(3, 0.5), rtol=0, atol=1e-15)
    np.testing.assert_allclose(result["weighted"], np.full(3, 0.1), rtol=0, atol=1e-15)
    missing, _ = mapped(mapping, {"a": positions["a"]}, {"a": 0.9})
    assert set(missing) == {"direct"}


def test_passthrough_prefix_and_composition() -> None:
    mapping = CompositeTrackerMapping(mappings=(
        TrackerMapping(entries={}, prefix="board_", passthrough_keypoints_as_landmarks=True,
                       known_tracker_keypoints={"board_corner"}),
        TrackerMapping(entries={"head": "nose"}),
    ))
    _, quality = mapped(mapping, {"board_corner": np.ones(3), "nose": np.zeros(3)}, {"board_corner": 0.8, "nose": 0.6})
    assert quality == {"corner": 0.8, "head": 0.6}


def test_anatomical_offset_quality_includes_frame_and_mapped_origin() -> None:
    mapping = TrackerMapping(entries={
        "center": ["left", "right"],
        "offset": {
            "form": "anatomical_offset", "origin": ["center"],
            "frame": {
                "lateral": {"from": "left", "to": "right", "kind": "exact"},
                "up": {"from": "center", "to": "top", "kind": "approximate"},
            },
            "offset": {"up": 0.1}, "reference_length": {"from": "left", "to": "right"},
        },
    })
    result, quality = mapped(
        mapping,
        {"left": np.array([-1., 0., 0.]), "right": np.array([1., 0., 0.]), "top": np.array([0., 0., 1.])},
        {"left": 0.9, "right": 0.8, "top": 0.3},
    )
    assert quality == {"center": 0.8, "offset": 0.3}
    np.testing.assert_allclose(result["offset"], [0., 0., 0.2], rtol=0, atol=1e-15)


@pytest.mark.parametrize("score", [float("nan"), -0.1, 1.1])
def test_invalid_quality_fails(score: float) -> None:
    with pytest.raises(ValueError, match="quality"):
        mapped(TrackerMapping(entries={"head": "nose"}), {"nose": np.zeros(3)}, {"nose": score})


def test_missing_quality_is_a_contract_error() -> None:
    plan = PreparedTrackerMapping.prepare(TrackerMapping(entries={"head": "nose"}), tracker_names=("nose",))
    with pytest.raises(ValueError, match="Quality must match"):
        plan.apply_with_quality(tracker_names=("nose",), positions=np.zeros((1, 1, 3)), quality=np.zeros((1, 0)))
