"""Connect tracker landmark evidence to Forge's model-owned alignment estimators."""

from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray
from skellyforge.core.biomechanics.alignment_definition import AlignmentDefinition
from skellyforge.core.biomechanics.body_alignment import BodyReferenceTrack
from skellyforge.core.biomechanics.ground_alignment import FootContactTrack
from skellyforge.core.math.geometry.spatial_vectors import Point
from skellyforge.core.skeleton.pose.hydration import (
    DegenerateObservations, MissingLandmarkObservations, hydrate_segment,
)
from skellyforge.core.skeleton.skeleton_pose import SegmentPose  # noqa: TC002 - evaluated by beartype

from freemocap.core.mapping.prepared_tracker_mapping import PreparedTrackerMapping
from freemocap.core.skeletons.tracked_skeleton_bundle import TrackedSkeletonBundle


@dataclass(frozen=True, slots=True, kw_only=True)
class AlignmentEvidenceRequest:
    """One model instance, actual timestamps, and measured reconstruction quality.

    Positions are Blender-convention millimeters. Quality is in [0,1], with zero
    for absent/rejected evidence. Single-camera planar results are not 3D evidence.
    """

    bundle: TrackedSkeletonBundle
    definition: AlignmentDefinition
    timestamps_seconds: NDArray[np.float64]
    keypoint_names: tuple[str, ...]
    positions: NDArray[np.float64]
    quality: NDArray[np.float64]
    minimum_quality: float

    def __post_init__(self) -> None:
        count = len(self.timestamps_seconds)
        if self.positions.shape != (count, len(self.keypoint_names), 3):
            raise ValueError("Alignment positions must match timestamp and keypoint axes")
        if self.quality.shape != self.positions.shape[:2]:
            raise ValueError("Alignment quality must match the position axes")
        if not np.isfinite(self.quality).all() or np.any((self.quality < 0) | (self.quality > 1)):
            raise ValueError("Alignment quality must be finite and in [0,1]")
        if not np.isfinite(self.timestamps_seconds).all() or np.any(np.diff(self.timestamps_seconds) <= 0):
            raise ValueError("Alignment timestamps must be finite and increase strictly")
        if len(set(self.keypoint_names)) != len(self.keypoint_names):
            raise ValueError("Alignment keypoint names must be unique")
        if not 0 < self.minimum_quality <= 1:
            raise ValueError("Alignment minimum_quality must be in (0,1]")
        if not np.isfinite(self.positions[self.quality > 0]).all():
            raise ValueError("Positive-quality alignment positions must be finite")
        for region in self.definition.body_regions:
            if self.bundle.skeleton.segments.get(region.name) is not region:
                raise ValueError("Alignment regions must belong to the bundle's model")
        for contact in self.definition.foot_contacts:
            if self.bundle.skeleton.landmarks.get(contact.name) is not contact:
                raise ValueError("Alignment contacts must belong to the bundle's model")


@dataclass(frozen=True, slots=True, kw_only=True)
class AlignmentEvidence:
    body_tracks: tuple[BodyReferenceTrack, ...]
    foot_contacts: tuple[FootContactTrack, ...]

    @classmethod
    def collect(cls, *, request: AlignmentEvidenceRequest) -> "AlignmentEvidence":
        count = len(request.timestamps_seconds)
        accepted = request.quality >= request.minimum_quality
        mapped = PreparedTrackerMapping.prepare(
            request.bundle.landmark_mapping, tracker_names=request.keypoint_names,
        ).apply_with_quality(
            tracker_names=request.keypoint_names,
            positions=np.where(accepted[..., None], request.positions, np.nan),
            quality=request.quality,
        )
        columns = {name: index for index, name in enumerate(mapped.landmark_names)}

        def weakest_quality(names) -> NDArray[np.float64]:
            # The weakest present landmark of each frame; a frame with none present has quality zero.
            selected = [columns[name] for name in names if name in columns]
            if not selected:
                return np.zeros(count)
            scores = np.where(mapped.present[:, selected], mapped.quality[:, selected], np.inf).min(axis=1)
            return np.where(np.isfinite(scores), scores, 0.0)

        poses: dict[str, list[SegmentPose | None]] = {
            region.name: [] for region in request.definition.body_regions
        }
        for frame_index in range(count):
            observed = {
                name: Point.from_array(values=mapped.positions[frame_index, column])
                for name, column in columns.items() if mapped.present[frame_index, column]
            }
            for region in request.definition.body_regions:
                try:
                    pose = hydrate_segment(segment=region, observed=observed)
                except (MissingLandmarkObservations, DegenerateObservations):
                    # An unobservable orientation contributes an explicit missing sample.
                    pose = None
                poses[region.name].append(pose)
        contact_positions = {}
        for contact in request.definition.foot_contacts:
            column = columns.get(contact.name)
            contact_positions[contact.name] = np.full((count, 3), np.nan) if column is None else np.where(
                mapped.present[:, column, None], mapped.positions[:, column], np.nan)
        return cls(
            body_tracks=tuple(BodyReferenceTrack.from_segment_poses(
                segment_name=region.name, poses=tuple(poses[region.name]), rest_pose=request.bundle.rest_pose,
                timestamps_seconds=request.timestamps_seconds, quality=weakest_quality(region.landmarks),
            ) for region in request.definition.body_regions),
            foot_contacts=tuple(FootContactTrack(
                landmark_name=name, timestamps_seconds=request.timestamps_seconds.copy(),
                positions=values, quality=weakest_quality((name,)),
            ) for name, values in contact_positions.items()),
        )
