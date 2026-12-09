"""Binding live cameras to a loaded calibration is total, injective, or refused.

The bind by camera key (ADR-3GQR):

- `bind_calibration_to_live_cameras` has a key pass after the exact ID pass and before the index pass. When the
  calibration holds a `camera_key`, and the key of each live `camera_id` is a calibration `camera_key`, it binds by
  key. The kind is `exact`, and the reason says "by camera_key". A calibration with no key skips the key pass.
- `live_camera_key(camera_id)` is the one place in Core that gives the key of a live `camera_id`: `camera_id` and
  the first 12 hexadecimal characters of the SHA-256 of the UTF-8 `camera_id`. It must equal the keys of the
  skellycam `Take` class.
- No migration: a calibration with file-name IDs stays unmatched, and the user calibrates again.
"""

import logging
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import pytest

from freemocap.core.tasks.calibration.shared import calibration_camera_binding as binding_module
from freemocap.core.tasks.calibration.shared.calibration_camera_binding import (
    CalibrationMatchKind,
    bind_calibration_to_live_cameras,
    live_camera_key,
)
from freemocap.core.tasks.calibration.shared.calibration_toml import CalibrationToml, _read_legacy_metadata
from freemocap.core.tasks.calibration.shared.camera_extrinsics import CameraExtrinsics
from freemocap.core.tasks.calibration.shared.camera_intrinsics import CameraIntrinsics
from freemocap.core.tasks.calibration.shared.camera_model import CameraModel


def build_calibration_camera(camera_id: str, index: int, camera_key: str | None = None) -> CameraModel:
    return CameraModel(
        id=camera_id,
        camera_key=camera_key,
        index=index,
        image_size=(1280, 720),
        intrinsics=CameraIntrinsics(fx=900.0, fy=900.0, cx=640.0, cy=360.0),
        extrinsics=CameraExtrinsics(
            quaternion_wxyz=np.array([1.0, 0.0, 0.0, 0.0]),
            translation=np.array([float(index) * 100.0, 0.0, 0.0]),
        ),
    )


def test_reported_double_bind_is_refused() -> None:
    """The regression case from the log storm.

    Live `583d` matched the calibration exactly, yet calibration `583d` was ALSO
    index-bound onto live `be07` — one calibration entry serving two cameras, and three
    cameras handed another camera's intrinsics. The id sets overlap, so the index order
    is not a relabelling of the same rig and the whole pass must be refused.
    """
    binding = bind_calibration_to_live_cameras(
        calibration_cameras=[
            build_calibration_camera("099c", 0),
            build_calibration_camera("fa5a", 1),
            build_calibration_camera("583d", 2),
        ],
        live_camera_indices={"d441": 0, "2ea4": 1, "be07": 2, "583d": 3},
    )

    assert binding.kind is CalibrationMatchKind.UNMATCHED
    assert binding.applicable is False
    assert set(binding.by_live_id) == {"d441", "2ea4", "be07", "583d"}
    assert all(model is None for model in binding.by_live_id.values())
    assert "583d" in binding.reason


def test_exact_id_match_binds_every_camera() -> None:
    calibration = [build_calibration_camera(f"cam{i}", i) for i in range(3)]

    binding = bind_calibration_to_live_cameras(
        calibration_cameras=calibration,
        live_camera_indices={"cam0": 0, "cam1": 1, "cam2": 2},
    )

    assert binding.kind is CalibrationMatchKind.EXACT
    assert binding.applicable is True
    assert {live_id: model.id for live_id, model in binding.by_live_id.items()} == {
        "cam0": "cam0",
        "cam1": "cam1",
        "cam2": "cam2",
    }


def test_live_subset_of_calibration_matches_exactly() -> None:
    """A camera being unplugged leaves its calibration entry unused, not the rig broken."""
    binding = bind_calibration_to_live_cameras(
        calibration_cameras=[build_calibration_camera(f"cam{i}", i) for i in range(3)],
        live_camera_indices={"cam0": 0, "cam2": 2},
    )

    assert binding.kind is CalibrationMatchKind.EXACT
    assert binding.applicable is True
    assert set(binding.by_live_id) == {"cam0", "cam2"}


def test_disjoint_ids_bind_by_structured_index() -> None:
    """Ids drifted but the rig is the same size and the id spaces do not overlap."""
    binding = bind_calibration_to_live_cameras(
        calibration_cameras=[
            build_calibration_camera("099c", 0),
            build_calibration_camera("fa5a", 1),
            build_calibration_camera("7b21", 2),
        ],
        live_camera_indices={"d441": 0, "2ea4": 1, "be07": 2},
    )

    assert binding.kind is CalibrationMatchKind.INDEX
    assert binding.applicable is True
    assert {live_id: model.id for live_id, model in binding.by_live_id.items()} == {
        "d441": "099c",
        "2ea4": "fa5a",
        "be07": "7b21",
    }
    assert binding.live_id_for_calibration_id == {"099c": "d441", "fa5a": "2ea4", "7b21": "be07"}


def test_take_calibration_binds_live_ids_by_camera_key() -> None:
    """A take calibration names cameras by label; live OS indexes 0, 6, 7 do not match 0, 1, 2."""
    calibration = [
        build_calibration_camera("16252b", 0, camera_key="key-1625"),
        build_calibration_camera("3b2dxx", 1, camera_key="key-3b2d"),
        build_calibration_camera("3572xx", 2, camera_key="key-3572"),
    ]
    with patch.object(binding_module, "live_camera_key", lambda camera_id: f"key-{camera_id}"):
        binding = bind_calibration_to_live_cameras(
            calibration_cameras=calibration,
            live_camera_indices={"3572": 0, "1625": 6, "3b2d": 7},
        )

    assert binding.kind is CalibrationMatchKind.EXACT
    assert binding.applicable is True
    assert {live_id: model.id for live_id, model in binding.by_live_id.items()} == {
        "3572": "3572xx",
        "1625": "16252b",
        "3b2d": "3b2dxx",
    }


def test_calibration_toml_without_keys_still_binds_by_index() -> None:
    """An old file has no camera_key, so the key pass does not run and the index pass binds."""
    document = CalibrationToml.from_calibration(
        cameras=[build_calibration_camera("099c", 0), build_calibration_camera("fa5a", 1)],
        metadata=_read_legacy_metadata({}),
    ).model_dump(mode="json", by_alias=True, exclude_none=True, round_trip=True)
    assert all("camera_key" not in document[name] for name in ("099c", "fa5a"))
    cameras = CalibrationToml.model_validate(document).to_cameras()

    with patch.object(binding_module, "live_camera_key", side_effect=AssertionError("not called")):
        binding = bind_calibration_to_live_cameras(
            calibration_cameras=cameras,
            live_camera_indices={"d441": 0, "2ea4": 1},
        )

    assert binding.kind is CalibrationMatchKind.INDEX
    assert {live_id: model.id for live_id, model in binding.by_live_id.items()} == {"d441": "099c", "2ea4": "fa5a"}


def test_live_camera_key_equals_the_key_that_a_skellycam_take_writes() -> None:
    """Pins the copied rule to skellycam's own Take, not to a second copy of the formula."""
    from skellycam.core.take_recorder.take import Take

    camera_ids = ["1625", "3b2d", "3572"]
    take = Take(None, "take", [SimpleNamespace(camera_id=camera_id) for camera_id in camera_ids], writer="test",
                host_ns=0, utc_ns=0, offset_min=0, lock_timeout_s=1.0, queue_seconds=1.0, stall_limit_s=1.0)

    assert [live_camera_key(camera_id) for camera_id in camera_ids] == take.keys
    assert live_camera_key("1625") == "16252b8ae4541022"


def test_two_live_cameras_sharing_an_index_is_refused() -> None:
    """Non-injective: both live cameras would claim the same calibration camera."""
    binding = bind_calibration_to_live_cameras(
        calibration_cameras=[
            build_calibration_camera("099c", 0),
            build_calibration_camera("fa5a", 1),
        ],
        live_camera_indices={"d441": 0, "2ea4": 0},
    )

    assert binding.kind is CalibrationMatchKind.UNMATCHED
    assert binding.applicable is False


def test_live_index_absent_from_calibration_is_refused() -> None:
    """Not total: a partial binding is not a binding."""
    binding = bind_calibration_to_live_cameras(
        calibration_cameras=[
            build_calibration_camera("099c", 0),
            build_calibration_camera("fa5a", 1),
        ],
        live_camera_indices={"d441": 0, "2ea4": 1, "be07": 2},
    )

    assert binding.kind is CalibrationMatchKind.UNMATCHED
    assert binding.applicable is False
    assert all(model is None for model in binding.by_live_id.values())


def test_calibration_reusing_an_index_is_refused() -> None:
    binding = bind_calibration_to_live_cameras(
        calibration_cameras=[
            build_calibration_camera("099c", 0),
            build_calibration_camera("fa5a", 0),
        ],
        live_camera_indices={"d441": 0, "2ea4": 1},
    )

    assert binding.kind is CalibrationMatchKind.UNMATCHED
    assert binding.applicable is False


@pytest.mark.parametrize(
    "calibration_cameras, live_camera_indices",
    [
        ([], {"d441": 0}),
        ([build_calibration_camera("099c", 0)], {}),
    ],
)
def test_empty_sides_are_unmatched_not_crashes(calibration_cameras, live_camera_indices) -> None:
    binding = bind_calibration_to_live_cameras(
        calibration_cameras=calibration_cameras,
        live_camera_indices=live_camera_indices,
    )

    assert binding.applicable is False
    assert binding.kind is CalibrationMatchKind.UNMATCHED


def test_binding_is_pure(caplog: pytest.LogCaptureFixture) -> None:
    """No logging, and the same input always yields the same answer.

    Purity is what lets the caller warn exactly once instead of every frame.
    """
    calibration = [build_calibration_camera("099c", 0), build_calibration_camera("fa5a", 1)]
    live = {"d441": 0, "2ea4": 5}

    with caplog.at_level(logging.DEBUG):
        first = bind_calibration_to_live_cameras(
            calibration_cameras=calibration, live_camera_indices=live
        )
        second = bind_calibration_to_live_cameras(
            calibration_cameras=calibration, live_camera_indices=live
        )

    assert caplog.records == []
    assert first == second
