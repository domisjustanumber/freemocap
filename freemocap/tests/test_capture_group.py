"""CaptureGroup and the frame-ring reads of the realtime pipeline, on real SkellyCam frame rings.

The pipeline attaches its own readers to the group's rings at start, reads group frame N of each camera, and never
closes or unlinks a ring that SkellyCam owns. A ring made again numbers its frames from 0 again, so the pipeline reads
ring frame N - `first_group_frame` (skellycam host-api.md 5), and it stops when the ring generation changes (3).
A ring whose `first_group_frame` is -1 has no frame yet. The newest group frame is the minimum, over the cameras, of
`first_group_frame` + the newest ring frame. `CaptureGroup` takes the ring generation and the ring infos from one
`ring_snapshot()` (3). Do not compare the ring frame numbers of two rings (ADR-0QFM).

The camera node, the skeleton inference node, the aggregator and the preview of a processed frame read through
`read_group` of `freemocap/core/pipeline/realtime/frame_rings.py`. The stand-in camera group of the certify checks and
the mock camera group of the e2e tests call `set_first_group_frame(0)` before the first write. Each gives
`ring_snapshot()` with no lock, because no thread changes its rings (ADR-0QFM).
"""
import threading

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
    newest_camera_reads,
    newest_group_frame_number,
    read_group_frame,
    upright_bgr,
)
from freemocap.tests.pipelines.mocks.rings import jpeg, jpeg_rings, write


@pytest.fixture
def rings():
    with jpeg_rings(("a", "b")) as made:
        yield made


def _group(infos) -> CameraGroup:
    """A skellycam group with only the ring fields that `ring_snapshot()` reads."""
    group = CameraGroup.__new__(CameraGroup)
    group.ring_infos, group.ring_generation, group._ring_lock = dict(infos), 0, threading.RLock()
    return group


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
    capture = CaptureGroup(_group(infos), global_kill_flag=None)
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


def test_a_ring_opened_again_is_read_by_group_frame():
    # b was unticked and ticked: its new ring starts at ring frame 0, at group frame 10 (skellycam host-api.md 5).
    with jpeg_rings(("a", "b"), first_group_frames={"b": 10}) as (_, writers, infos):
        for number in range(13):
            write(writers["a"], number, jpeg())
        for number in range(3):
            write(writers["b"], number, jpeg(), arrival_ns=5_000 + number)
        readers = attach_readers(infos)
        newest = dict.fromkeys(readers, -1)
        try:
            assert newest_group_frame_number(readers, newest) == 12
            assert newest == {"a": 12, "b": 2}  # the probe keeps ring frame numbers
            reads = read_group_frame(readers, 12)
            assert {camera_id: read.arrival_ns for camera_id, read in reads.items()} == {"a": 1_012, "b": 5_002}
            assert set(read_group_frame(readers, 9)) == {"a"}  # b's ring starts after group frame 9
        finally:
            close_readers(readers)


def test_a_ring_before_its_gate_join_has_no_group_frame():
    with jpeg_rings(("a", "b"), first_group_frames={"b": -1}) as (_, writers, infos):
        write(writers["a"], 0, jpeg())
        write(writers["b"], 0, jpeg())
        readers = attach_readers(infos)
        try:
            assert newest_group_frame_number(readers, dict.fromkeys(readers, -1)) == -1
            assert set(read_group_frame(readers, 0)) == {"a"}
        finally:
            close_readers(readers)


def test_capture_group_stops_when_the_ring_generation_changes(rings):
    _, _, infos = rings
    group = _group(infos)
    group.ring_generation = 4
    capture = CaptureGroup(group, global_kill_flag=None)
    try:
        assert capture.ring_infos == infos and not capture.rings_changed
        group.ring_generation = 5  # an untick: the key of the camera goes
        assert capture.rings_changed
        group.ring_generation = 6  # the tick: the key comes back with a new ring; the stop stays
        assert capture.rings_changed
    finally:
        capture.close_transport()
