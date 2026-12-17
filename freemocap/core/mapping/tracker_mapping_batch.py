"""Array mapping across frames; missing dependencies never become observations."""

from dataclasses import dataclass

import numpy as np


@dataclass(frozen=True)
class MappedLandmarkBatch:
    landmark_names: tuple[str, ...]
    positions: np.ndarray
    present: np.ndarray


def map_tracker_batch(
    mapping, *, tracker_names: tuple[str, ...], positions: np.ndarray
) -> MappedLandmarkBatch:
    """One-shot mapping; use PreparedTrackerMapping to reuse a configured plan."""
    from freemocap.core.mapping.prepared_tracker_mapping import PreparedTrackerMapping

    return PreparedTrackerMapping.prepare(mapping, tracker_names=tracker_names).apply(
        tracker_names=tracker_names, positions=positions
    )


def map_tracker_frame(
    mapping, *, tracker_positions: dict[str, np.ndarray]
) -> dict[str, np.ndarray]:
    """One-shot mapping of one frame; the input names are the tracker axis, and a NaN point is absent."""
    from freemocap.core.mapping.prepared_tracker_mapping import PreparedTrackerMapping

    return PreparedTrackerMapping.prepare(
        mapping, tracker_names=tuple(tracker_positions)
    ).apply_frame(tracker_positions=tracker_positions)
