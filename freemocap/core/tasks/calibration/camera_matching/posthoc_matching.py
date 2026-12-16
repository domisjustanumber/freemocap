"""Resolve recorded observation sources onto unchanged calibration camera models."""

from dataclasses import dataclass
from freemocap.core.tracking.observation_series import ObservationFrames
from freemocap.core.tracking.observation_arrays import ambiguous_instances

import numpy as np
from skellytracker.core.data_primitives.observation import Observation

from freemocap.core.pipeline.posthoc.video_group_helper import VideoMetadata
from freemocap.core.tasks.calibration.camera_matching.matching_evaluation import match_camera_geometry
from freemocap.core.tasks.calibration.camera_matching.matching_models import (
    CameraMatchingConfig, CameraMatchingRequest, CameraMatchingResult, CameraMatchingStatus, MatchingFailurePolicy,
)
from freemocap.core.tasks.calibration.camera_matching.observation_sampling import MatchingSampleLayout, sample_recorded_observations, select_matching_point_names
from freemocap.core.tasks.calibration.shared.camera_model import CameraModel


def require_processing_assignment(*, result: CameraMatchingResult, config: CameraMatchingConfig) -> tuple[int, ...]:
    """Apply posthoc continuation policy without mislabeling fitness as verified."""
    if result.assignment is None:
        raise ValueError(f"No camera assignment available for triangulation: {result.status}")
    if config.failure_policy is MatchingFailurePolicy.STOP and result.status not in (
        CameraMatchingStatus.INITIAL_ACCEPTED, CameraMatchingStatus.MATCHED, CameraMatchingStatus.DISABLED,
    ):
        raise ValueError(f"Camera matching stopped by configured failure policy: {result.status}")
    return result.assignment


@dataclass(frozen=True, slots=True)
class PosthocMatchingRequest:
    frames: list[dict[str, Observation]] | ObservationFrames
    videos: dict[str, VideoMetadata]
    cameras: tuple[CameraModel, ...]
    config: CameraMatchingConfig

    def calibrated(self) -> tuple[dict[str, VideoMetadata], tuple[CameraModel, ...]]:
        """The recorded cameras that 3D uses, and their calibration cameras in the same order (ADR-W99Y).

        A camera_key is a sure identity. When a recorded camera has a key of the calibration, 3D uses only the
        recorded cameras whose key the calibration holds, and ignores the others. With no key match, each recorded
        camera needs a calibration camera, and the geometry matching assigns them.
        """
        by_key = {camera.camera_key: camera for camera in self.cameras if camera.camera_key is not None}
        kept = {source: video for source, video in self.videos.items() if video.camera_key in by_key}
        if not kept:
            return dict(self.videos), self.cameras
        if len(kept) < 2:
            raise ValueError(
                f"Only {len(kept)} of the recorded cameras ({', '.join(kept)}) is in the calibration "
                f"(recorded cameras: {', '.join(self.videos)}; calibration cameras: "
                f"{', '.join(camera.id for camera in self.cameras)}). 3D needs at least two calibrated cameras.")
        return kept, tuple(by_key[video.camera_key] for video in kept.values())

    def evaluate(self) -> CameraMatchingResult:
        if not self.frames:
            raise ValueError("Camera matching requires recorded observations")
        videos, cameras = self.calibrated()
        source_ids = tuple(videos)
        sample_count = min(len(self.frames), max(24, 2 * self.config.minimum_frames))
        frame_indices = np.linspace(0, len(self.frames) - 1, sample_count, dtype=int)
        sampled = [{source: self.frames[index][source] for source in videos} for index in frame_indices]
        names = select_matching_point_names(frames=sampled, minimum_visibility=self.config.minimum_point_visibility)
        by_id = {camera.id: index for index, camera in enumerate(cameras)}
        initial = tuple(by_id[source] for source in source_ids) if all(source in by_id for source in source_ids) else None
        if cameras is not self.cameras:  # matched by key: camera i belongs to source i
            initial = tuple(range(len(cameras)))
        if not names:
            return CameraMatchingResult(status=CameraMatchingStatus.INSUFFICIENT, assignment=initial, fitness=None, search=None)
        layout = MatchingSampleLayout(
            source_ids=source_ids, point_names=names,
            image_sizes=tuple((video.width, video.height) for video in videos.values()),
            minimum_visibility=self.config.minimum_point_visibility,
        )
        pixels = sample_recorded_observations(layout=layout, frames=sampled, maximum_frames=max(2, sample_count))
        # A detector-local instance ordering cannot establish cross-view identity.
        for frame_index, frame in enumerate(sampled):
            if any(ambiguous_instances(observation) for observation in frame.values()):
                pixels[:, frame_index] = np.nan
        return match_camera_geometry(request=CameraMatchingRequest(
            source_ids=source_ids, image_sizes=layout.image_sizes, cameras=cameras,
            pixels=pixels, initial_assignment=initial, config=self.config,
        ))

    def resolve(self, *, result: CameraMatchingResult) -> dict[str, CameraModel]:
        assignment = require_processing_assignment(result=result, config=self.config)
        videos, cameras = self.calibrated()
        return {source: cameras[index] for source, index in zip(videos, assignment, strict=True)}
