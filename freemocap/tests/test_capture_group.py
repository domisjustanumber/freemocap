"""CaptureGroup and the frame-ring reads of the realtime pipeline, on real SkellyCam frame rings.

The pipeline attaches its own readers to the group's rings at start, reads group frame N of each camera, and never
closes or unlinks a ring that SkellyCam owns. A ring made again numbers its frames from 0 again, so equal numbers are
then not one moment: the pipeline stops on a changed ring name and on frames of one group frame far apart in time.
"""
import pytest
from dataclasses import replace
from freemocap_stream.image_payload import IMAGE_HEADER, PAYLOAD_HEADER
from skellycam.core.camera_group.camera_group import CameraGroup
from skellycam.core.ipc.frame_ring import FrameFlag, FrameRingReader

from freemocap.core.pipeline.realtime.capture_group import CaptureGroup
from freemocap.core.pipeline.realtime.frame_rings import (
    any_ring_closed,
    attach_readers,
    close_readers,
    MAX_GROUP_ARRIVAL_SPREAD_NS,
    OUT_OF_STEP_ADVICE,
    encode_group_payload,
    newest_camera_reads,
    newest_group_frame_number,
    out_of_step_error,
    read_group_frame,
    upright_bgr,
)
from freemocap.tests.pipelines.mocks.rings import jpeg, jpeg_rings, write


@pytest.fixture
def rings():
    with jpeg_rings(("a", "b")) as made:
        yield made


def test_group_frame_is_the_newest_frame_that_each_camera_has(rings):
    creators, writers, infos = rings
    readers = attach_readers(infos)
    newest = dict.fromkeys(readers, -1)
    try:
        assert newest_group_frame_number(readers, newest) == -1
        for number in range(3):
            write(writers["a"], number, jpeg())
        write(writers["b"], 0, jpeg())
        write(writers["b"], 1, b"", flags=FrameFlag.CAPTURE_ERROR)
        assert newest_group_frame_number(readers, newest) == 1
        assert newest == {"a": 2, "b": 1}
        write(writers["b"], 2, jpeg())
        assert newest_group_frame_number(readers, newest) == 2
        assert set(read_group_frame(readers, 1)) == {"a"}  # a flagged frame has no image
        assert not any_ring_closed(readers.values())
        creators["b"].set_closed()
        assert any_ring_closed(readers.values())
    finally:
        close_readers(readers)
    assert readers == {}


def test_upright_image_goes_through_unchanged_and_a_turned_one_is_turned(rings):
    _, writers, infos = rings
    readers = attach_readers(infos)
    try:
        write(writers["a"], 0, jpeg())
        write(writers["b"], 0, jpeg(), rotation=90)
        reads = read_group_frame(readers, 0)
        timestamp, payload = encode_group_payload(0, reads, infos)
    finally:
        close_readers(readers)
    assert timestamp == 1_000.0
    assert PAYLOAD_HEADER.unpack_from(payload, 0) == (0, 0, 2)
    first = IMAGE_HEADER.unpack_from(payload, PAYLOAD_HEADER.size)
    assert first[:2] == (1, 0) and first[2].rstrip(b"\0") == b"a" and first[4:7] == (64, 48, 3)
    start = PAYLOAD_HEADER.size + IMAGE_HEADER.size
    assert payload[start:start + first[7]] == reads["a"].payload
    second = IMAGE_HEADER.unpack_from(payload, start + first[7])
    assert second[2].rstrip(b"\0") == b"b" and second[3] == 1 and second[4:6] == (48, 64)
    turned = upright_bgr(reads["b"])
    assert turned.shape == (64, 48, 3) and turned[0, -1].mean() > 200  # the bright corner is now top-right


def test_pipeline_reads_its_own_readers_and_never_closes_the_groups_rings(rings):
    creators, writers, infos = rings
    group = CameraGroup.__new__(CameraGroup)
    group.ring_infos = dict(infos)
    capture = CaptureGroup(group, global_kill_flag=None)
    write(writers["a"], 0, jpeg())
    write(writers["b"], 0, jpeg())
    assert capture.ring_infos == infos
    assert set(capture.read_group_frame(0)) == {"a", "b"}
    capture.close_transport()
    capture.close_transport()
    assert capture.read_group_frame(0) == {}
    reader = FrameRingReader.attach(creators["a"].name)  # the ring is still there
    reader.close()


def test_camera_only_preview_pairs_each_camera_by_its_newest_frame(rings):
    _, writers, infos = rings
    readers = attach_readers(infos)
    newest = {}
    try:
        write(writers["a"], 0, jpeg())
        assert newest_camera_reads(readers, newest) == {}  # b has no frame yet
        for number in range(5):
            write(writers["b"], number, jpeg())  # b numbers from 0 again, as after a restart; a is behind
        reads = newest_camera_reads(readers, newest)
        assert {camera_id: read.frame_number for camera_id, read in reads.items()} == {"a": 0, "b": 4}
        assert newest_camera_reads(readers, newest) == {}  # nothing new
        write(writers["a"], 1, jpeg())
        assert newest_camera_reads(readers, newest) == {}  # wait until every camera has a new frame
        write(writers["b"], 5, b"", flags=FrameFlag.CAPTURE_ERROR)
        assert set(newest_camera_reads(readers, newest)) == {"a"}  # a flagged frame has no image
    finally:
        close_readers(readers)


def test_rings_in_step_pass_the_arrival_check(rings):
    _, writers, infos = rings
    period_ns = 200_000_000  # 5 fps: the gate pairs frames up to about one period apart
    for number in range(3):
        write(writers["a"], number, jpeg(), arrival_ns=number * period_ns)
        write(writers["b"], number, jpeg(), arrival_ns=number * period_ns + period_ns)
    readers = attach_readers(infos)
    try:
        reads = read_group_frame(readers, newest_group_frame_number(readers, dict.fromkeys(readers, -1)))
    finally:
        close_readers(readers)
    assert out_of_step_error(2, {camera_id: read.arrival_ns for camera_id, read in reads.items()}) is None
    assert out_of_step_error(2, {"a": 0, "b": MAX_GROUP_ARRIVAL_SPREAD_NS}) is None
    assert out_of_step_error(2, {}) is None


def test_rings_with_offset_numbering_give_the_out_of_step_error(rings):
    _, writers, infos = rings
    period_ns = 33_000_000
    for number in range(3):
        write(writers["a"], number, jpeg(), arrival_ns=number * period_ns)
    for number in range(2):  # b was made again 10 frames after a started, so its numbers are 10 behind
        write(writers["b"], number, jpeg(), arrival_ns=(10 + number) * period_ns)
    readers = attach_readers(infos)
    try:
        group_frame = newest_group_frame_number(readers, dict.fromkeys(readers, -1))
        reads = read_group_frame(readers, group_frame)
    finally:
        close_readers(readers)
    error = out_of_step_error(group_frame, {camera_id: read.arrival_ns for camera_id, read in reads.items()})
    assert error is not None and "a +0 ms, b +330 ms" in error and error.endswith(OUT_OF_STEP_ADVICE)
    assert "close all cameras and connect them again" in OUT_OF_STEP_ADVICE


def test_capture_group_sees_a_changed_ring_name(rings):
    _, _, infos = rings
    group = CameraGroup.__new__(CameraGroup)
    group.ring_infos = dict(infos)
    capture = CaptureGroup(group, global_kill_flag=None)
    try:
        assert not capture.rings_changed
        reopening = group.ring_infos.pop("b")  # a reopen takes the camera out of the group for seconds
        assert capture.rings_changed
        group.ring_infos["b"] = replace(reopening, jpeg_ring_name="skc-new-ring")
        assert capture.rings_changed
        group.ring_infos["b"] = reopening
        assert not capture.rings_changed
    finally:
        capture.close_transport()
