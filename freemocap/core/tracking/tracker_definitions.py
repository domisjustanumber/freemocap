"""Application names for the point schemas of the detector choices."""
from pydantic import BaseModel

from freemocap.core.tracking.pipeline_runs import detector_connections, detector_point_names

class TrackerDefinition(BaseModel):
    name: str
    tracked_points: tuple[str, ...]
    connections: tuple[tuple[str, str], ...]

SAVED_TRACKER_NAMES = {"rtmpose": "rtmpose_wholebody", "mediapipe": "mediapipe_wholebody"}
"""The existing recording source identifiers of the detector choices."""

def tracker_definition(detector_type: str) -> TrackerDefinition:
    # Built at each call, not at import: an import loads no skellytracker pipeline.
    return TrackerDefinition(name=SAVED_TRACKER_NAMES[detector_type], tracked_points=detector_point_names(detector_type),
                             connections=detector_connections(detector_type))
