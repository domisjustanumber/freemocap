"""Frame-preserving annotation encoding and publication for recording videos."""

from dataclasses import dataclass
from contextlib import nullcontext
from pathlib import Path
from freemocap.core.recording.run_output_path import run_output_path
from freemocap.core.pipeline.performance_report import PerformanceReport

import cv2
import numpy as np
from numpy.typing import NDArray
from freemocap.core.pipeline.posthoc.pyav_video_writer import PyavVideoWriter
from skellycam.core.recorders.videos.video_derivation import VideoDerivation
from freemocap.core.pipeline.posthoc.annotation_style import ObservationAnnotator
from skellytracker.core.data_primitives.observation import Observation

from freemocap.core.pipeline.posthoc.annotation_input import AnnotationInput
from freemocap.core.pipeline.posthoc.annotated_take_video import AnnotatedTakeVideo, camera_sidecar_path
from freemocap.core.pipeline.posthoc.video_group_helper import VideoMetadata
from freemocap.system.default_paths import ANNOTATED_VIDEOS_FOLDER_NAME


@dataclass(frozen=True, slots=True)
class AnnotationOutputRequest:
    recording_path: Path
    pipeline_id: str
    video: VideoMetadata
    input_mode: AnnotationInput
    performance: PerformanceReport | None = None
    camera_id: str | None = None
    run_id: int = 0


class AnnotationVideoOutput:
    take_video: AnnotatedTakeVideo | None = None  # a take camera gives only the MKV form (ADR-JN12), no MP4

    def __init__(self, request: AnnotationOutputRequest) -> None:
        self.request = request
        directory = request.recording_path / ANNOTATED_VIDEOS_FOLDER_NAME
        source = request.video.file_path
        self.destination = run_output_path(directory / f"{source.name}.annotated.mp4", request.run_id)
        directory = self.destination.parent
        directory.mkdir(parents=True, exist_ok=True)
        self.temporary = directory / f".{source.name}.{request.pipeline_id}.partial.mp4"
        self.writer: PyavVideoWriter | None = None
        self.base_reader: cv2.VideoCapture | None = None
        self.frames_written = 0
        try:
            camera_sidecar = camera_sidecar_path(source)
            if camera_sidecar is not None:
                if request.input_mode == AnnotationInput.ANNOTATED:
                    raise ValueError(f"Annotated input needs an annotated MP4, and a take camera has none: {source}")
                self.take_video = AnnotatedTakeVideo(recording_path=request.recording_path, camera_video=source,
                    camera_sidecar=camera_sidecar, run_id=request.run_id,
                    width=request.video.width, height=request.video.height)
                self.earlier_mp4, self.destination = self.destination, self.take_video.video
                return
            if request.input_mode == AnnotationInput.ANNOTATED:
                if not self.destination.is_file():
                    raise FileNotFoundError(f"Annotated input does not exist: {self.destination}")
                relationship = VideoDerivation.from_video(path=self.destination)
                expected_source = source.resolve().relative_to(request.recording_path.resolve()).as_posix()
                if relationship is None or relationship.source_video != expected_source or relationship.frame_count != request.video.frame_count:
                    raise ValueError(f"Annotated input does not declare the expected source: {self.destination}")
                self.base_reader = cv2.VideoCapture(str(self.destination), cv2.CAP_FFMPEG)
                if not self.base_reader.isOpened():
                    raise RuntimeError(f"Cannot open annotated input: {self.destination}")
                if int(self.base_reader.get(cv2.CAP_PROP_FRAME_COUNT)) != request.video.frame_count:
                    raise ValueError("Annotated input frame count does not match raw video")
            self.writer = PyavVideoWriter(
                path=str(self.temporary), fps=request.video.fps,
                width=request.video.width, height=request.video.height,
            )
            self.writer.set_container_metadata(metadata=VideoDerivation(
                source_video=source.resolve().relative_to(request.recording_path.resolve()).as_posix(),
                frame_count=request.video.frame_count,
            ).to_container_metadata())
        except Exception:
            self.close()
            raise

    def write_frame(
        self, *, image: NDArray[np.uint8], observation: Observation, annotator: ObservationAnnotator,
    ) -> None:
        if self.writer is None and self.take_video is None:
            raise RuntimeError("Annotation output is closed")
        if observation.frame_number != self.frames_written:
            raise ValueError("Annotation frames must be written in contiguous recording order")
        if self.base_reader is not None:
            success, image = self.base_reader.read()
            if not success or image is None:
                raise RuntimeError(f"Annotated input ends before frame {self.frames_written}: {self.destination}")
        performance = self.request.performance
        label = f"camera.{self.request.camera_id or self.request.video.file_path.name}"
        with performance.measure(f"{label}.draw") if performance is not None else nullcontext():
            annotated = annotator.annotate(image=image, observation=observation)
        with performance.measure(f"{label}.encode_write") if performance is not None else nullcontext():
            if self.take_video is not None:
                self.take_video.add(annotated)
            else:
                self.writer.write(annotated)
        self.frames_written += 1

    def publish(self) -> None:
        if self.frames_written != self.request.video.frame_count:
            raise ValueError("Cannot publish an incomplete annotated video")
        if self.take_video is not None:
            self.take_video.publish()
            self.earlier_mp4.unlink(missing_ok=True)  # an earlier build wrote this camera and run as MP4
            return
        if self.writer is None:
            raise RuntimeError("Annotation output is closed")
        self.writer.release()
        self.writer = None
        if self.base_reader is not None:
            self.base_reader.release()
            self.base_reader = None
        try:
            self.temporary.replace(self.destination)
        except OSError as error:
            if not isinstance(error, PermissionError) and getattr(error, 'winerror', None) not in (32, 33):
                raise
            raise PermissionError(
                f'Could not replace annotated video "{self.destination}". '
                'Access was denied; the file may be in use by another program. '
                'Is this recording open in Blender? Close the recording in Blender '
                'or any other program using this video, then retry processing. '
                'If the problem continues, check the file and folder write permissions.'
            ) from error

    def close(self) -> None:
        try:
            if self.writer is not None:
                self.writer.release()
                self.writer = None
        finally:
            if self.base_reader is not None:
                self.base_reader.release()
                self.base_reader = None
            if self.temporary.exists():
                self.temporary.unlink()
            if self.take_video is not None:
                self.take_video.close()
