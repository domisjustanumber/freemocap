"""The message model: dataclasses + CBOR encode round-trip."""
from __future__ import annotations

import cbor2
import pytest

from freemocap.core.streaming.message_model import (
    AppStateMessage,
    ChannelBlock,
    ChannelKind,
    CoordinateConvention,
    FrameMessage,
    LogMessage,
    LogRecord,
    MessageEnvelope,
    ModelInstance,
    encode_message,
)


def test_channel_block_packs_float32_little_endian():
    block = ChannelBlock.from_float32_rows(
        kind=ChannelKind.SEGMENT_ORIGINS,
        columns=("x", "y", "z"),
        rows=[[0.0, 0.0, 0.0], [0.0, 0.0, 100.0]],
    )
    assert block.kind == ChannelKind.SEGMENT_ORIGINS
    assert block.names is None  # index-keyed against the model's segments
    assert block.columns == ("x", "y", "z")
    assert len(block.data) == 6 * 4  # 2 rows x 3 columns x 4 bytes


def test_channel_block_carries_inline_names_for_tracker_keypoints():
    block = ChannelBlock.from_float32_rows(
        kind=ChannelKind.KEYPOINTS_3D,
        columns=("x", "y", "z", "reprojection_error"),
        rows=[[0.0, 0.0, 0.0, 0.5]],
        names=("nose",),
    )
    assert block.names == ("nose",)


def test_frame_message_round_trips_cbor():
    block = ChannelBlock.from_float32_rows(
        kind=ChannelKind.SEGMENT_ORIGINS,
        columns=("x", "y", "z"),
        rows=[[0.0, 0.0, 100.0]],
    )
    frame = FrameMessage(
        envelope=MessageEnvelope(timestamp=1.5),
        frame_number=99,
        instances=(ModelInstance(instance_id=0, model_id="standard_human", channels=(block,)),),
        image=b"\xff\xd8\xff",
    )
    decoded = cbor2.loads(encode_message(frame))
    assert decoded["kind"] == "frame"
    assert decoded["timestamp"] == 1.5
    assert decoded["frame_number"] == 99
    assert decoded["instances"][0]["instance_id"] == 0
    assert decoded["instances"][0]["channels"][0]["kind"] == "SEGMENT_ORIGINS"
    assert decoded["image"] == b"\xff\xd8\xff"


def test_coordinate_convention_defaults_to_blender_convention():
    message = CoordinateConvention()
    assert message.units.value == "mm"
    assert message.handedness.value == "right"
    assert message.up_axis.value == "+z"
    assert message.forward_axis.value == "+y"
    assert message.rotation_frame.value == "local"
    assert message.rotation_form.value == "quaternion"


def test_app_state_carries_each_camera_status_the_stop_reason_of_a_pipeline_and_the_rescan_counts():
    status = {"state": "failed", "failure": {"stage": "open", "reason": "device busy", "code": "busy"},
              "warnings": [{"kind": "add_light", "camera_ids": ["1"], "text": "Camera 1: add light"}]}
    state = {"camera_groups": {"g": {"id": "g", "configs": {"1": {}}, "alive": True, "recording_in_progress": False,
                                     "cameras": {"1": {"pid": -1, "name": "camera 1", "alive": False, "status": status}}}},
             "realtime_pipelines": [{"id": "p", "camera_group_id": "g", "camera_ids": ["1"], "alive": False,
                                     "error": "stopped", "stop_cause": "cameras_changed"}],
             "calibration_cleared": True, "device_changes": 3, "detected_changes": 2}
    decoded = cbor2.loads(encode_message(AppStateMessage.from_state_dict(server_pid=1, state=state)))["state"]
    assert decoded["camera_groups"]["g"]["cameras"]["1"]["status"] == status
    assert decoded["realtime_pipelines"][0]["error"] == "stopped"
    assert decoded["realtime_pipelines"][0]["stop_cause"] == "cameras_changed"  # ADR-C1H1
    assert decoded["calibration_cleared"] is True
    # the two rescan counts of skellycam: the camera list of the UI detects again when they differ
    assert (decoded["device_changes"], decoded["detected_changes"]) == (3, 2)


@pytest.mark.parametrize("thread", [2**53 - 1, 2**53, 2**53 + 1, 2**64 - 1])
def test_log_thread_is_an_exact_cbor_integer(thread):
    record = LogRecord.from_logging_dict({"thread": thread})
    decoded = cbor2.loads(encode_message(LogMessage(record=record)))["record"]["thread"]
    assert type(decoded) is int
    assert decoded == thread


@pytest.mark.parametrize("invalid", [True, -1, 2**64])
def test_log_thread_rejects_values_outside_uint64(invalid):
    with pytest.raises(ValueError, match="unsigned 64-bit"):
        LogRecord.from_logging_dict({"thread": invalid})
