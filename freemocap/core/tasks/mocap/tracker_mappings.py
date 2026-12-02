"""Application-facing access to the detector point names and the freemocap-owned mappings."""
from freemocap.core.mapping.composite_tracker_mapping import CompositeTrackerMapping
from freemocap.core.mapping.mapping_paths import HAND_MAPPING, STANDARD_HUMAN_MAPPINGS
from freemocap.core.mapping.tracker_mapping import TrackerMapping
from freemocap.core.tracking.pipeline_runs import detector_point_names


def tracker_keypoint_names(detector_type: str) -> tuple[str, ...]:
    """Publish the detector's point names in Core's established sorted channel order."""
    return tuple(sorted(detector_point_names(detector_type)))

def load_standard_human_mapping(detector_type: str) -> CompositeTrackerMapping:
    return CompositeTrackerMapping(tuple(TrackerMapping.from_yaml(path) for path in STANDARD_HUMAN_MAPPINGS[detector_type]))


def hand_point_names(side: str) -> tuple[str, ...]:
    """The hands-only point names of one side, `{side}_hand/<name>`, in the order of the run."""
    return tuple(name for name in detector_point_names("mediapipe_hands") if name.startswith(f"{side}_hand/"))


def load_hand_only_mapping(side: str) -> TrackerMapping:
    """The hand mapping of one side for the hands-only pipeline, which has no body wrist.

    The entries of that side come from the shared hand file. The hand wrist `{side}_hand/wrist` is the carpal origin,
    and it replaces the body wrist as the origin, frame start and reference start of each CMC estimate.
    """
    if side not in ("left", "right"):
        raise ValueError(f"Unknown hand side {side!r}")
    body_wrist, wrist = f"body/{side}_wrist", f"{side}_hand/wrist"

    def rewire(rule):
        if isinstance(rule, dict):
            return {key: rewire(value) for key, value in rule.items()}
        if isinstance(rule, list):
            return [rewire(value) for value in rule]
        return wrist if rule == body_wrist else rule

    snapshot, = TrackerMapping.from_yaml(HAND_MAPPING).mapping_snapshots()
    entries = {name: rewire(rule) for name, rule in snapshot.entries.items() if name.startswith(f"{side}_")}
    entries[f"{side}_carpal_origin"] = wrist
    return TrackerMapping(entries, known_tracker_keypoints=set(hand_point_names(side)))
