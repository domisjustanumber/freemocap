"""The annotated video of a take camera (ADR-JN12, skellyspecs recording-files SPEC.md section 18.2).

Rules that these tests check:
- A take camera file is a `.mkv` with a sidecar whose first line is `# skellyspecs=video_timing`.
- A run that writes annotated videos writes, for each take camera, only
  `annotated_videos/<rec>.<camera_label>.annotated.mkv` with its sidecar `<rec>.<camera_label>.annotated.csv`.
  It writes no annotated MP4 for a take camera, and it removes the `<video file name>.annotated.mp4` of the same
  camera and run that an earlier build wrote. A source that is not a take camera file gets the MP4 as before.
  For run N other than 0 the two files are in `annotated_videos/run-<N>/` and have `.run-<N>` before the suffix.
- The annotated input mode (`AnnotationInput.ANNOTATED`) draws on an annotated MP4. For a take camera it stops
  with an error, because a take camera has no annotated MP4.
- The MKV has the camera file form: one `V_MJPEG` track, block k is camera block k, at the container
  timestamp of position k (SFF-736).
- Block k holds the camera JPEG bytes unchanged when the run did not process position k or its row is
  `missing`. Each other block is the drawn frame, encoded with `cv2.imencode` at quality 90 (SFF-850).
- The sidecar is a copy of the camera sidecar. Only `format_version`, `writer`, `byte_offset`, `byte_size` and
  `crc32` change, and the line `format_prerelease` of an older skellycam goes. A row with no camera block keeps empty byte fields (SFF-896).
  freemocap writes `format_version` `2.0.0-alpha.1` and the writer `freemocap <version>`.
- The writer writes `.<name>.partial.csv` and `.<name>.partial.mkv` (`<name>` is the final name with no suffix,
  skellyspecs ADR-SD6Q), then renames the sidecar first and the video second (SFF-852). A stopped write removes
  both partial files.
- Both files are manifest `files` items with the role `annotated_video`, the owner `freemocap` and their
  SHA-256. `cameras` and the items of other owners do not change. `writer` is the freemocap writer (SFF-723,
  SFF-725, SFF-897). freemocap holds `.processing.lock` for this write and waits up to 30 s for the lock.
- The writer uses `MkvFile`, `sidecar` and `folder_files` of skellycam `core/take_recorder`. It does not copy them.
- Playback discovery lists the annotated MKV once, and the recording status counts it once. Its sidecar is not a
  video. The MKV has no source tag in its container: its source is the manifest camera of the `camera_label` of
  its sidecar, and its frame count is the number of blocks. Playback gives it the timeline of that camera.
- Each run lists only its own annotated videos (ADR-G859): the folder of `run_output_path` for that run
  (`annotated_video_folder`). The bundle gives them in `videos.annotated_runs` by run id (run 0 only with no
  manifest), and `videos.sources["annotated"]` is the set of the selected run. The bundle media hold the annotated
  media of each run. A stream URL of run N other than 0 has `run_id=N`, and the video route and its browser stream
  read that folder. The playback manifest gives each run only its own annotated media.
"""
import hashlib
import json
import zlib
from pathlib import Path
from unittest.mock import Mock

import av
import cv2
import numpy as np
import pytest
from skellycam.core.take_recorder import sidecar
from skellycam.core.take_recorder.mkv import MkvFile
from skellycam.core.take_recorder.placeholder import build_placeholder, parse_sof

from freemocap.core.pipeline.posthoc import annotated_take_video as module
from freemocap.core.pipeline.posthoc.annotation_input import AnnotationInput
from freemocap.core.pipeline.posthoc.annotation_style import ObservationAnnotator
from freemocap.core.pipeline.posthoc.annotation_output import AnnotationOutputRequest, AnnotationVideoOutput
from freemocap.core.pipeline.posthoc.video_group_helper import VideoMetadata
from fastapi import HTTPException

from freemocap.api.http.playback import playback_router
from freemocap.api.http.playback.playback_router import _include_annotated_media
from freemocap.api.http.playback.resource_loading import RecordingResource
from freemocap.core.playback.media_selection import PlaybackVideoSource, discover_video_paths
from freemocap.core.recording.playback_queries import PlaybackManifest, PlaybackMedia, PlaybackRun, PlaybackTimeline
from freemocap.system.recording_status.recording_status import compute_recording_status
from skellytracker.core.data_primitives.observation import Observation

REC, LABEL, SIZE = "take", "a1b2c3", (64, 48)
K1 = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56,
      14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92,
      49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99]
K2 = [17, 18, 24, 47] + [99] * 4 + [18, 21, 26, 66] + [99] * 4 + [24, 26, 56] + [99] * 5 + [47, 66] + [99] * 38


def jpeg(value: int) -> bytes:
    return cv2.imencode(".jpg", np.full((SIZE[1], SIZE[0], 3), value, np.uint8))[1].tobytes()


def make_take(folder: Path) -> tuple[Path, list[bytes]]:
    """A take with one camera: rows 0 and 2 are frames, row 1 is `missing` with a placeholder, row 3 has no block."""
    media = folder / "synchronized_videos"
    media.mkdir(parents=True)
    video = media / f"{REC}.{LABEL}.mkv"
    blocks = [jpeg(40), build_placeholder(parse_sof(jpeg(40))), jpeg(200)]
    mkv = MkvFile(video, num=30, den=1, width=SIZE[0], height=SIZE[1])
    for k, block in enumerate(blocks):
        mkv.mux(block, k)
    mkv.close_container()
    mkv.raw.close()
    data, at, offsets = video.read_bytes(), 0, []
    for block in blocks:
        at = data.index(block, at)
        offsets.append(at)
        at += len(block)
    rows = [sidecar.Row(0, 10, 1000, 900, 0, offsets[0], len(blocks[0])),
            sidecar.Row(1, None, None, None, sidecar.MISSING, offsets[1], len(blocks[1])),
            sidecar.Row(2, 12, 3000, 2900, sidecar.GAP, offsets[2], len(blocks[2])),
            sidecar.Row(3, None, None, None, sidecar.MISSING, None, None)]
    header = [("skellyspecs", "video_timing"), ("format_version", "2.0"), ("format_prerelease", 1),
              ("writer", "skellycam 9.9.9"), ("take_uuid", "0" * 32), ("camera_key", "a1b2c3d4"),
              ("camera_label", LABEL), ("nominal_rate", "30/1"), ("display_rotation", 90)]
    video.with_suffix(".csv").write_bytes(
        b"".join(sidecar.header_line(k, v) for k, v in header) + sidecar.COLUMN_LINE
        + b"".join(sidecar.row_line(row) for row in rows)
        + b"# fit_segment pos_first=0 pos_last=3 t0_ns=0 period_ps=33333333333\n"
        + sidecar.end_line(4, 1, 2))
    (folder / "recording_manifest.json").write_text(json.dumps({
        "skellyspecs": "recording_manifest", "format_version": "2.0", "format_prerelease": 1,
        "writer": "skellycam 9.9.9", "take_uuid": "0" * 32, "recording_name": REC,
        "cameras": [{"camera_key": "a1b2c3d4", "camera_label": LABEL, "group_position": 0,
                     "video": f"synchronized_videos/{REC}.{LABEL}.mkv", "timing": f"synchronized_videos/{REC}.{LABEL}.csv",
                     "calibration_camera": None}],
        "files": [{"path": f"{REC}_info.json", "role": "capture_info", "owner": "skellycam", "sha256": "f" * 64}],
        "warnings": []}, indent=2), encoding="utf-8")
    return video, blocks


def write(folder: Path, run_id: int, images) -> module.AnnotatedTakeVideo:
    video = folder / "synchronized_videos" / f"{REC}.{LABEL}.mkv"
    output = module.AnnotatedTakeVideo(recording_path=folder, camera_video=video,
        camera_sidecar=module.camera_sidecar_path(video), run_id=run_id, width=SIZE[0], height=SIZE[1])
    try:
        for image in images:
            output.add(image)
        output.publish()
    finally:
        output.close()
    return output


def frame(value: int) -> np.ndarray:
    return np.full((SIZE[1], SIZE[0], 3), value, np.uint8)


def read_rows(path: Path) -> tuple[list[bytes], list[list[bytes]]]:
    lines = path.read_bytes().split(b"\n")[:-1]
    return [line for line in lines if line.startswith(b"#")], [line.split(b",") for line in lines
                                                               if line and not line.startswith(b"#") and not line.startswith(b"frame,")]


@pytest.mark.parametrize("run_id, relative", [
    (0, f"annotated_videos/{REC}.{LABEL}.annotated"),
    (2, f"annotated_videos/run-2/{REC}.{LABEL}.annotated.run-2"),
])
def test_names_blocks_sidecar_and_manifest(tmp_path, run_id, relative):
    camera_video, blocks = make_take(tmp_path)
    output = write(tmp_path, run_id, [frame(90), frame(0), None])
    assert output.video == tmp_path / f"{relative}.mkv" and output.timing == tmp_path / f"{relative}.csv"
    assert not list(output.video.parent.glob(".*"))
    data = output.video.read_bytes()

    comments, rows = read_rows(output.timing)
    camera_comments, camera_rows = read_rows(camera_video.with_suffix(".csv"))
    changed = {b"# format_version=2.0.0-alpha.1", f"# writer={module.WRITER}".encode()}
    assert [line for line in comments if not line.startswith((b"# format_", b"# writer="))] == \
        [line for line in camera_comments if not line.startswith((b"# format_", b"# writer="))]
    assert changed <= set(comments) and comments.index(f"# writer={module.WRITER}".encode()) == 2
    for row, camera_row in zip(rows, camera_rows, strict=True):
        assert row[:5] == camera_row[:5]
        assert row[7] == f"{zlib.crc32(b','.join(row[:7])):08x}".encode()
    assert rows[3][5:7] == [b"", b""]
    payloads = [data[int(row[5]):int(row[5]) + int(row[6])] for row in rows[:3]]

    # Row 0 is drawn and encoded; row 1 is `missing` and row 2 was not processed: both are camera bytes.
    assert payloads[0] != blocks[0] and abs(cv2.imdecode(np.frombuffer(payloads[0], np.uint8), 1).mean() - 90) < 3
    assert payloads[1:] == blocks[1:]
    with av.open(str(output.video)) as container:
        stream = container.streams.video[0]
        assert stream.codec_context.name == "mjpeg" and len(container.streams) == 1
        packets = [packet for packet in container.demux(stream) if packet.size]
        assert [bytes(packet) for packet in packets] == payloads
        assert [packet.pts for packet in packets] == [0, 33, 67]

    manifest = json.loads((tmp_path / "recording_manifest.json").read_text(encoding="utf-8"))
    assert manifest["writer"] == module.WRITER and manifest["cameras"][0]["camera_label"] == LABEL
    assert manifest["files"] == sorted([
        {"path": f"{REC}_info.json", "role": "capture_info", "owner": "skellycam", "sha256": "f" * 64},
        *({"path": f"{relative}.{suffix}", "role": "annotated_video", "owner": "freemocap",
           "sha256": hashlib.sha256((tmp_path / f"{relative}.{suffix}").read_bytes()).hexdigest()}
          for suffix in ("csv", "mkv"))], key=lambda item: item["path"].encode())


def test_encoded_jpeg_uses_the_ijg_quality_90_tables(tmp_path):
    make_take(tmp_path)
    output = write(tmp_path, 0, [frame(90), frame(0), frame(0)])
    _, rows = read_rows(output.timing)
    payload = output.video.read_bytes()[int(rows[0][5]):][:int(rows[0][6])]
    tables, at = {}, 2
    while payload[at + 1] != 0xDA:
        length = int.from_bytes(payload[at + 2:at + 4], "big")
        if payload[at + 1] == 0xDB:
            body = payload[at + 4:at + 2 + length]
            for start in range(0, len(body), 65):
                tables[body[start] & 15] = sorted(body[start + 1:start + 65])
        at += 2 + length
    scaled = lambda table: sorted(max(1, (value * 20 + 50) // 100) for value in table)
    assert tables == {0: scaled(K1), 1: scaled(K2)}


def test_sidecar_is_renamed_before_the_video_and_a_rerun_replaces_the_items(tmp_path, monkeypatch):
    make_take(tmp_path)
    renames, real = [], module.os.replace
    monkeypatch.setattr(module.os, "replace", lambda source, target: (renames.append((Path(source).name, Path(target).name)), real(source, target)))
    write(tmp_path, 0, [frame(90), frame(0), frame(0)])
    name = f"{REC}.{LABEL}.annotated"
    assert renames[:2] == [(f".{name}.partial.csv", f"{name}.csv"), (f".{name}.partial.mkv", f"{name}.mkv")]
    write(tmp_path, 0, [frame(30), frame(0), frame(0)])
    manifest = json.loads((tmp_path / "recording_manifest.json").read_text(encoding="utf-8"))
    assert [item["path"] for item in manifest["files"]].count(f"annotated_videos/{name}.mkv") == 1


def test_a_stopped_write_leaves_no_partial_or_final_file(tmp_path):
    make_take(tmp_path)
    video = tmp_path / "synchronized_videos" / f"{REC}.{LABEL}.mkv"
    output = module.AnnotatedTakeVideo(recording_path=tmp_path, camera_video=video,
        camera_sidecar=module.camera_sidecar_path(video), run_id=0, width=SIZE[0], height=SIZE[1])
    output.add(frame(90))
    with pytest.raises(ValueError, match="incomplete"):
        output.publish()
    output.close()
    assert not list((tmp_path / "annotated_videos").iterdir())


def annotate(tmp_path: Path, video: Path, frames: int,
             input_mode: AnnotationInput = AnnotationInput.RAW) -> AnnotationVideoOutput:
    metadata = VideoMetadata(file_path=video, width=SIZE[0], height=SIZE[1], fps=30.0, frame_count=frames,
                             fourcc="MJPG", duration_seconds=frames / 30)
    annotator = Mock(spec=ObservationAnnotator)
    annotator.annotate.side_effect = lambda image, observation: image
    output = AnnotationVideoOutput(AnnotationOutputRequest(recording_path=tmp_path, pipeline_id="test",
        video=metadata, input_mode=input_mode))
    try:
        for number in range(frames):
            output.write_frame(image=frame(90), observation=Observation(frame_number=number, image_size=SIZE), annotator=annotator)
        output.publish()
    finally:
        output.close()
    return output


def test_a_take_camera_gets_only_the_mkv_and_playback_and_status_list_it_once(tmp_path):
    camera_video, _ = make_take(tmp_path)
    folder = tmp_path / "annotated_videos"
    folder.mkdir()
    (folder / f"{REC}.{LABEL}.mkv.annotated.mp4").write_bytes(b"an MP4 of an earlier build")
    output = annotate(tmp_path, camera_video, 3)
    name = f"{REC}.{LABEL}.annotated"
    assert output.destination == folder / f"{name}.mkv"
    assert sorted(path.name for path in folder.iterdir()) == [f"{name}.csv", f"{name}.mkv"]
    assert discover_video_paths(folder=folder) == (folder / f"{name}.mkv",)
    status = compute_recording_status(tmp_path)
    assert status.has_annotated_videos and status.annotated_video_count == 1
    timeline = PlaybackTimeline(sensor_group="cameras", source=LABEL, frame_numbers=(0, 1, 2), timestamps_s=(0.0, 0.04, 0.07))
    raw = PlaybackMedia(video_source=PlaybackVideoSource.SYNCHRONIZED, video_filename=camera_video.name,
                        nominal_fps=30.0, timeline=timeline)
    assert _include_annotated_media(folder=tmp_path, media=(raw,), run_id=0)[1:] == (raw.model_copy(update={
        "video_source": PlaybackVideoSource.ANNOTATED, "video_filename": f"{name}.mkv"}),)


def test_raw_and_annotated_videos_list_the_cameras_in_the_order_of_the_camera_group(tmp_path):
    """The file names hold camera labels, so the order by name is not the order of the take player."""
    def names(suffix: str) -> list[str]:
        return [f"{REC}.{label}{suffix}" for label in ("c0ffee", "a1b2c3", "52e1b7")]
    for suffix in (".mkv", ".annotated.mkv", ".annotated.run-2.mkv"):
        folder = tmp_path / suffix
        folder.mkdir()
        for position, name in enumerate(names(suffix)):
            (folder / name).write_bytes(b"")
            (folder / name).with_suffix(".csv").write_bytes(
                b"# skellyspecs=video_timing\n" + sidecar.header_line("group_position", position) + sidecar.COLUMN_LINE)
        (folder / "another video.mp4").write_bytes(b"")
        assert [path.name for path in discover_video_paths(folder=folder)] == [*names(suffix), "another video.mp4"]


def test_a_source_that_is_not_a_take_camera_still_gets_the_mp4(tmp_path):
    video = tmp_path / "synchronized_videos" / "camera.mp4"
    video.parent.mkdir()
    output = annotate(tmp_path, video, 2)
    folder = tmp_path / "annotated_videos"
    assert output.destination == folder / "camera.mp4.annotated.mp4"
    assert [path.name for path in folder.iterdir()] == ["camera.mp4.annotated.mp4"]
    assert module.annotated_video_derivation(recording_path=tmp_path, path=output.destination).model_dump() == {
        "source_video": "synchronized_videos/camera.mp4", "frame_count": 2}


def test_annotated_input_of_a_take_camera_stops_with_an_error(tmp_path):
    camera_video, _ = make_take(tmp_path)
    with pytest.raises(ValueError, match="a take camera has none"):
        annotate(tmp_path, camera_video, 3, AnnotationInput.ANNOTATED)
    assert not list((tmp_path / "annotated_videos").iterdir())


def test_a_video_with_no_take_sidecar_writes_no_mkv(tmp_path):
    video = tmp_path / "camera.mkv"
    video.write_bytes(b"")
    assert module.camera_sidecar_path(video) is None
    video.with_suffix(".csv").write_bytes(b"frame,timestamp\n")
    assert module.camera_sidecar_path(video) is None


def test_each_run_lists_and_streams_only_its_own_annotated_videos(tmp_path, monkeypatch):
    """The owner agreed (Q190): "Annotated" shows the files of the chosen run. Run 0 and run 2 have annotated
    videos, run 1 has none: no run lists the files of another run."""
    take = tmp_path / REC
    camera_video, _ = make_take(take)
    write(take, 0, [frame(90), frame(0), None])
    write(take, 2, [frame(90), frame(0), None])
    (take / f"{REC}_data.parquet").write_bytes(b"")
    timeline = PlaybackTimeline(sensor_group="cameras", source=LABEL, frame_numbers=(0, 1, 2), timestamps_s=(0.0, 0.04, 0.07))
    saved = PlaybackMedia(video_source=PlaybackVideoSource.SYNCHRONIZED, video_filename=camera_video.name, nominal_fps=30.0, timeline=timeline)
    runs = tuple(PlaybackRun(model_sources={}, run_id=run_id, models=(), channels=(), static_channels=(), timelines=(), media=(saved,))
                 for run_id in (0, 1, 2))
    monkeypatch.setattr(playback_router, "playback_manifest",
                        lambda path: PlaybackManifest(recording_id=REC, revision="r", selected_run_id=2, runs=runs))
    name = f"{REC}.{LABEL}.annotated"
    bundle = playback_router.get_recording_bundle(recording_id=REC, recording_parent_directory=str(tmp_path))
    listed = {run_id: [video.filename for video in info.videos] for run_id, info in bundle.videos.annotated_runs.items()}
    assert listed == {0: [f"{name}.mkv"], 1: [], 2: [f"{name}.run-2.mkv"]}
    assert not bundle.videos.annotated_runs[1].available
    assert bundle.videos.sources["annotated"] == bundle.videos.annotated_runs[2]
    assert "run_id=2" in bundle.videos.annotated_runs[2].videos[0].stream_url
    assert "run_id" not in bundle.videos.annotated_runs[0].videos[0].stream_url
    raw = next(item for item in bundle.media if item.video_source == PlaybackVideoSource.SYNCHRONIZED)
    annotated = {item.video_filename: item for item in bundle.media if item.video_source == PlaybackVideoSource.ANNOTATED}
    assert set(annotated) == {f"{name}.mkv", f"{name}.run-2.mkv"}
    assert raw.timeline == timeline and all(item.timeline == timeline for item in annotated.values())
    assert not [error for error in bundle.errors if error.resource in (RecordingResource.ANNOTATED_VIDEO, RecordingResource.MEDIA_ASSOCIATIONS)]

    def stream(video_id: str, run_id: int) -> Path:
        return Path(playback_router.stream_video(recording_id=REC, video_id=video_id, source="annotated",
                                                 recording_parent_directory=str(tmp_path), run_id=run_id).path)
    assert stream(f"{name}.run-2.mkv", 2) == take / "annotated_videos" / "run-2" / f"{name}.run-2.mkv"
    assert stream(f"{name}.mkv", 0) == take / "annotated_videos" / f"{name}.mkv"
    with pytest.raises(HTTPException):
        stream(f"{name}.mkv", 2)

    manifest = playback_router.get_playback_manifest(recording_id=REC, recording_parent_directory=str(tmp_path))
    assert {run.run_id: [item.video_filename for item in run.media[1:]] for run in manifest.runs} == {
        0: [f"{name}.mkv"], 1: [], 2: [f"{name}.run-2.mkv"]}
