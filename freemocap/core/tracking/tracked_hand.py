"""freemocap's own hand type for the output `hands`: skellytracker's `StageObservation` has no field for hands."""
from dataclasses import dataclass

from skellytracker.core.data_primitives import Keypoints, StageObservation

@dataclass(frozen=True, slots=True)
class TrackedHand:
    """One present row of the output `hands` of one camera, with its point names as `{side}_hand/<name>`."""

    track_id: int
    """skellytracker's track id of the row, local to one camera. A new id is not always a new hand."""
    handedness: str
    """`left` or `right`: the true side on an image that is not mirrored."""
    keypoints: Keypoints


@dataclass
class HandsStageObservation(StageObservation):
    """The stage `hands` of a hands-only observation. Its `keypoints` is None; each hand holds its own points."""

    hands: tuple[TrackedHand, ...] = ()
