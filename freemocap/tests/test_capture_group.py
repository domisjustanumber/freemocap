"""CaptureGroup and the frame-ring reads of the realtime pipeline, on real SkellyCam frame rings.

The pipeline attaches its own readers to the group's rings at start, reads group frame N of each camera, and never
closes or unlinks a ring that SkellyCam owns.
"""
import pytest
from freemocap_stream.image_payload import IMAGE_HEADER, PAYLOAD_HEADER
from skellycam.core.camera_group.camera_group import CameraGroup
from skellycam.core.ipc.frame_ring import FrameFlag, FrameRingReader

from freemocap.core.pipeline.realtime.capture_group import CaptureGroup
from freemocap.core.pipeline.realtime.frame_rings import (
    any_ring_closed,
    attach_readers,
    close_readers,
    encode_group_payload,
    newest_group_frame_number,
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
    try:
        assert newest_group_frame_number(readers.values()) == -1
        for number in range(3):
            write(writers["a"], number, jpeg())
        write(writers["b"], 0, jpeg())
        write(writers["b"], 1, b"", flags=FrameFlag.CAPTURE_ERROR)
        assert newest_group_frame_number(readers.values()) == 1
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
