"""Bundle-adjustment solver operating directly on list[CameraModel].

Free-function port of what was AniposeCameraGroup. The optimizer mutates
the supplied cameras list in place: each iteration replaces extrinsics
and overwrites intrinsics fields per `camera_model_solver_ops`.
"""
from __future__ import annotations

import logging
import multiprocessing.synchronize  # noqa: TC003
from typing import Any

import cv2
import numpy as np
from freemocap.core.tasks.calibration.shared.transform_math import build_transformation_matrix, get_rtvec
from numpy.typing import NDArray  # noqa: TC002
from scipy import optimize
from scipy.sparse import dok_matrix
from skellycam.core.types.type_overloads import CameraIdString

from freemocap.core.tasks.calibration.charuco_board import charuco_board_ops
from freemocap.core.tasks.calibration.shared.calibration_recording_error import CalibrationRecordingError
from freemocap.core.tasks.calibration.anipose_calibration.helpers.camera_model_solver_ops import (
    PARAMS_PER_CAMERA,
    apply_camera_params,
    apply_extrinsics,
    pack_camera_params,
)
from freemocap.core.tasks.calibration.anipose_calibration.helpers.freemocap_anipose import (
    extract_points,
    extract_roration_translation_vectors,
    get_connections,
    get_error_dict,
    get_initial_extrinsics,
    merge_rows,
    remap_ids,
    resample_points,
    subset_extra,
    transform_points, BoardObservations,
)
from freemocap.core.tasks.calibration.shared.camera_extrinsics import CameraExtrinsics
from freemocap.core.tasks.calibration.shared.camera_model import CameraModel  # noqa: TC001
from skellytracker.core.detectors.calibration import CharucoBoardDefinition  # noqa: TC002

logger = logging.getLogger(__name__)

def camera_ids_from_camera_models(cameras: list[CameraModel]) -> list[CameraIdString]:
    return [CameraIdString(cam.id) for cam in cameras]


def _make_triangulator(cameras: list[CameraModel]):
    """Build a Triangulator from the current (in-flight) camera state.

    Solver iterations mutate camera intrinsics/extrinsics, so this rebuilds
    on every call. Construction cost is microseconds; solver iterations
    take seconds.
    """
    from freemocap.core.tasks.triangulation.triangulator import Triangulator
    return Triangulator(cameras=cameras)


def triangulate(
        cameras: list[CameraModel],
        points: NDArray[np.float64],
        undistort: bool = True,
        use_outlier_rejection: bool = True,
        kill_event: multiprocessing.synchronize.Event | None = None,
) -> NDArray[np.float64] | None:
    """Triangulate a (num_cameras, N, 2) image-point array to (N, 3) world points."""
    from freemocap.core.tasks.triangulation.helpers.triangulation_config import TriangulationConfig

    if points.shape[0] != len(cameras):
        raise ValueError(
            f"First dim should equal number of cameras ({len(cameras)}), "
            f"but shape is {points.shape}"
        )

    one_point = False
    if len(points.shape) == 2:
        points = points.reshape(-1, 1, 2)
        one_point = True

    if kill_event is not None and kill_event.is_set():
        return None

    triangulator = _make_triangulator(cameras)
    result = triangulator.triangulate(
        data2d=points,
        config=TriangulationConfig(use_outlier_rejection=use_outlier_rejection),
        assume_undistorted_normalized=not undistort,
    )
    out = result.points_3d
    if one_point:
        out = out[0]
    return out


def reprojection_error(
        cameras: list[CameraModel],
        points_3d: NDArray[np.float64],
        points_2d: NDArray[np.float64],
        mean: bool = False,
) -> NDArray[np.float64] | float:
    """Reprojection error between 3-D points and 2-D observations."""
    one_point = False
    if len(points_3d.shape) == 1 and len(points_2d.shape) == 2:
        points_3d = points_3d.reshape(1, 3)
        points_2d = points_2d.reshape(-1, 1, 2)
        one_point = True

    num_cameras, num_points, _ = points_2d.shape
    if points_3d.shape != (num_points, 3):
        raise ValueError(
            f"2D/3D shape mismatch: 2D={points_2d.shape}, 3D={points_3d.shape}"
        )

    triangulator = _make_triangulator(cameras)
    if mean:
        errors = triangulator.mean_reprojection_error(
            points_3d=points_3d, points_2d_pixel=points_2d,
        )
    else:
        errors = triangulator.signed_reprojection_error(
            points_3d=points_3d, points_2d_pixel=points_2d,
        )

    if one_point:
        errors = float(errors[0]) if mean else errors.reshape(-1, 2)
    return errors


def average_error(
        cameras: list[CameraModel],
        points_2d: NDArray[np.float64],
        median: bool = False,
) -> float:
    points_3d = triangulate(cameras, points_2d)
    errors = reprojection_error(cameras, points_3d, points_2d, mean=True)
    return float(np.median(errors)) if median else float(np.mean(errors))


def iterative_bundle_adjustment(
        cameras: list[CameraModel],
        points_2d: NDArray[np.float64],
        board_observations: BoardObservations,
        num_iterations: int = 10,
        damping_start: float = 15,
        damping_end: float = 1,
        max_nfev: int = 200,
        ftol: float = 1e-4,
        num_samples_per_iteration: int = 100,
        num_samples_full: int = 1000,
        error_threshold: float = 0.3,
        rng: np.random.Generator | None = None,
) -> float:
    """Iterative bundle adjustment with a decaying outlier-rejection schedule.

    Mutates `cameras` in place. Returns the final median reprojection error. `rng` drives the point
    resampling and the board-pose seeding; None uses the global numpy generator.
    """
    if points_2d.shape[0] != len(cameras):
        raise ValueError(
            f"First dim should equal number of cameras ({len(cameras)}), "
            f"but shape is {points_2d.shape}"
        )

    points_2d_full = points_2d
    board_observations_full = board_observations

    points_2d, board_observations = resample_points(
        points_2d_full, board_observations_full, num_samples=num_samples_full, rng=rng
    )
    error = average_error(cameras, points_2d, median=True)

    logger.info(f"Reprojection error before bundle adjustment: {error:.4f} pixels ")

    mus = np.exp(np.linspace(np.log(damping_start), np.log(damping_end), num=num_iterations))

    for iteration in range(num_iterations):
        points_2d, board_observations = resample_points(
            points_2d_full, board_observations_full, num_samples=num_samples_full, rng=rng
        )
        points_3d = triangulate(cameras, points_2d)
        errors_full = reprojection_error(cameras, points_3d, points_2d, mean=False)
        errors_norm = reprojection_error(cameras, points_3d, points_2d, mean=True)

        error_dict = get_error_dict(errors_full)
        max_error = 0
        min_error = 0
        for k, v in error_dict.items():
            num, percents = v
            max_error = max(percents[-1], max_error)
            min_error = max(percents[0], min_error)
        mu = max(min(max_error, mus[iteration]), min_error)

        good = errors_norm < mu
        board_observations_good = subset_extra(board_observations, good)
        points_2d_samp, board_observations_samp = resample_points(
            points_2d[:, good], board_observations_good, num_samples=num_samples_per_iteration, rng=rng
        )

        error = float(np.median(errors_norm))

        if error < error_threshold:
            break

        logger.info(
            f"Iteration {iteration + 1}/{num_iterations}: error={error:.4f}, mu={mu:.2f}, inliers={np.sum(good)}/{len(good)}")

        bundle_adjust(
            cameras,
            points_2d_samp,
            board_observations_samp,
            loss="linear",
            ftol=ftol,
            max_nfev=max_nfev,
            rng=rng,
        )

    points_2d, board_observations = resample_points(
        points_2d_full, board_observations_full, num_samples=num_samples_full, rng=rng
    )
    points_3d = triangulate(cameras, points_2d)
    errors_full = reprojection_error(cameras, points_3d, points_2d, mean=False)
    errors_norm = reprojection_error(cameras, points_3d, points_2d, mean=True)
    error_dict = get_error_dict(errors_full)

    max_error = 0
    min_error = 0
    for k, v in error_dict.items():
        num, percents = v
        max_error = max(percents[-1], max_error)
        min_error = max(percents[0], min_error)
    mu = max(max(max_error, damping_end), min_error)

    good = errors_norm < mu
    board_observations_good = subset_extra(board_observations, good)
    bundle_adjust(
        cameras,
        points_2d[:, good],
        board_observations_good,
        loss="linear",
        ftol=ftol,
        max_nfev=max(200, max_nfev),
        rng=rng,
    )

    return average_error(cameras, points_2d, median=True)


def bundle_adjust(
        cameras: list[CameraModel],
        points_2d: NDArray[np.float64],
        board_observations: BoardObservations,
        loss: str = "linear",
        threshold: float = 50,
        ftol: float = 1e-4,
        max_nfev: int = 1000,
        start_params: NDArray[np.float64] | None = None,
        rng: np.random.Generator | None = None,
) -> float:
    """Single scipy.least_squares bundle-adjust pass; mutates cameras in place."""
    if points_2d.shape[0] != len(cameras):
        raise ValueError(
            f"First dim should equal number of cameras ({len(cameras)}), "
            f"but shape is {points_2d.shape}"
        )

    board_observations.corner_ids_map = remap_ids(board_observations.corner_ids)

    x0, num_camera_params = _initialize_params_bundle(cameras, points_2d, board_observations, rng)

    if start_params is not None:
        x0 = start_params
        num_camera_params = PARAMS_PER_CAMERA

    jac_sparse = _jac_sparsity_bundle(cameras, points_2d, num_camera_params, board_observations)

    opt = optimize.least_squares(
        _error_fun_bundle,
        x0,
        jac_sparsity=jac_sparse,
        f_scale=threshold,
        x_scale="jac",
        loss=loss,
        ftol=ftol,
        method="trf",
        tr_solver="lsmr",
        verbose=2,
        max_nfev=max_nfev,
        args=(cameras, points_2d, num_camera_params, board_observations),
    )

    for camera_index, cam in enumerate(cameras):
        param_start = camera_index * num_camera_params
        param_end = (camera_index + 1) * num_camera_params
        apply_camera_params(cam, opt.x[param_start:param_end])

    return average_error(cameras, points_2d)


def _error_fun_bundle(
        params: NDArray[np.float64],
        cameras: list[CameraModel],
        points_2d: NDArray[np.float64],
        num_camera_params: int,
        board_observations: BoardObservations,
) -> NDArray[np.float64]:
    """Residual function for scipy.least_squares bundle adjustment.

    Previously decorated with ``@jit(parallel=True, forceobj=True)`` which
    forced Numba into *object mode* — it cannot compile functions that
    mutate Python objects (CameraModel) or call arbitrary Python functions
    (reprojection_error → Triangulator).  Object-mode Numba provides zero
    speed benefit and emitted a type-inference warning on every run.

    Instead, we now inline the two hot-path operations:

    1. **apply_camera_params** — directly set camera attributes from the
       param slice, avoiding the function-call / object-construction
       overhead of ``CameraExtrinsics.from_rodrigues`` inside the old
       helper.
    2. **reprojection_error** — directly call ``cv2.projectPoints`` per
       camera instead of building a full ``Triangulator`` object on every
       solver iteration.
    """
    good = ~np.isnan(points_2d)
    num_cameras = len(cameras)
    num_points = points_2d.shape[1]

    # -- Inline apply_camera_params: mutate cameras directly from params --
    for camera_index in range(num_cameras):
        param_start = camera_index * num_camera_params
        p = params[param_start: param_start + num_camera_params]
        cam = cameras[camera_index]
        focal = float(p[6])
        cam.intrinsics.fx = focal
        cam.intrinsics.fy = focal
        cam.intrinsics.k1 = float(p[7])
        cam.intrinsics.k2 = 0.0
        cam.intrinsics.p1 = 0.0
        cam.intrinsics.p2 = 0.0
        cam.extrinsics = CameraExtrinsics.from_rodrigues(
            rvec=np.asarray(p[0:3], dtype=np.float64),
            tvec=np.asarray(p[3:6], dtype=np.float64),
        )

    # -- Extract 3D points from param vector --
    total_cam_params = num_camera_params * num_cameras
    num_3d_params = num_points * 3
    points_3d_test = params[total_cam_params: total_cam_params + num_3d_params].reshape(-1, 3)

    # -- Inline reprojection error (avoids Triangulator construction) --
    nan_mask = np.isnan(points_3d_test).any(axis=1)
    valid_pts = points_3d_test[~nan_mask].reshape(-1, 1, 3)
    projected_all = np.empty((num_cameras, num_points, 2), dtype=np.float64)
    for cam_idx, cam in enumerate(cameras):
        if valid_pts.shape[0] == 0:
            projected_all[cam_idx] = np.nan
            continue
        proj, _ = cv2.projectPoints(
            valid_pts,
            cam.extrinsics.rodrigues_vector,
            cam.extrinsics.translation,
            cam.intrinsics.to_camera_matrix(),
            cam.intrinsics.to_dist_coeffs(),
        )
        full = np.full((num_points, 2), np.nan, dtype=np.float64)
        full[~nan_mask] = proj.reshape(-1, 2)
        projected_all[cam_idx] = full

    signed_errors = points_2d - projected_all  # (num_cameras, num_points, 2)
    errors_reproj = signed_errors[good]

    # -- Board-object constraint residuals (unchanged logic) --
    ids = board_observations.corner_ids_map
    objp = board_observations.object_points
    min_scale = np.min(objp[objp > 0])
    num_boards = int(np.max(ids)) + 1
    board_param_start = total_cam_params + num_3d_params
    rvecs = params[board_param_start: board_param_start + num_boards * 3].reshape(-1, 3)
    tvecs = params[board_param_start + num_boards * 3: board_param_start + num_boards * 6].reshape(-1, 3)
    expected = transform_points(objp, rvecs[ids], tvecs[ids])
    errors_obj = 2 * (points_3d_test - expected).ravel() / min_scale

    return np.hstack([errors_reproj, errors_obj])


def _jac_sparsity_bundle(
        cameras: list[CameraModel],
        points_2d: NDArray[np.float64],
        num_camera_params: int,
        board_observations: BoardObservations,
) -> dok_matrix:
    point_indices = np.zeros(points_2d.shape, dtype="int32")
    cam_indices = np.zeros(points_2d.shape, dtype="int32")

    for point_index in range(points_2d.shape[1]):
        point_indices[:, point_index] = point_index
    for camera_index in range(points_2d.shape[0]):
        cam_indices[camera_index] = camera_index

    good = ~np.isnan(points_2d)

    ids = board_observations.corner_ids_map
    num_boards = int(np.max(ids)) + 1
    total_board_params = num_boards * 6

    num_cameras = points_2d.shape[0]
    num_points = points_2d.shape[1]
    total_params_reproj = num_cameras * num_camera_params + num_points * 3
    num_params = total_params_reproj + total_board_params

    num_good_values = np.sum(good)
    num_errors = num_good_values + (num_points * 3 if board_observations is not None else 0)

    A_sparse = dok_matrix((num_errors, num_params), dtype="int16")

    cam_indices_good = cam_indices[good]
    point_indices_good = point_indices[good]
    ix = np.arange(num_good_values)

    for param_offset in range(num_camera_params):
        A_sparse[ix, cam_indices_good * num_camera_params + param_offset] = 1
    for coord in range(3):
        A_sparse[ix, num_cameras * num_camera_params + point_indices_good * 3 + coord] = 1

    if board_observations is not None:
        point_ix = np.arange(num_points)
        for i in range(3):
            for j in range(3):
                A_sparse[num_good_values + point_ix * 3 + i, total_params_reproj + ids * 3 + j] = 1
                A_sparse[
                    num_good_values + point_ix * 3 + i,
                    total_params_reproj + num_boards * 3 + ids * 3 + j,
                ] = 1
        for i in range(3):
            A_sparse[
                num_good_values + point_ix * 3 + i,
                num_cameras * num_camera_params + point_ix * 3 + i,
            ] = 1

    return A_sparse


def _initialize_params_bundle(
        cameras: list[CameraModel],
        points_2d: NDArray[np.float64],
        board_observations: BoardObservations,
        rng: np.random.Generator | None = None,
) -> tuple[NDArray[np.float64], int]:
    """Build the initial parameter vector for bundle adjustment.

    Layout: [camera_params... | 3d_points... | board_rvecs... | board_tvecs...]
    """

    cam_params = np.hstack([pack_camera_params(cam) for cam in cameras])
    num_camera_params = len(cam_params) // len(cameras)
    total_cam_params = len(cam_params)

    num_cameras, num_points, _ = points_2d.shape
    if num_cameras != len(cameras):
        raise ValueError("Camera count mismatch between cameras and 2D points")

    points_3d = triangulate(cameras, points_2d)

    ids = board_observations.corner_ids_map
    num_boards = int(np.max(ids[~np.isnan(ids)])) + 1
    total_board_params = num_boards * 6

    rvecs = np.zeros((num_boards, 3), dtype="float64")
    tvecs = np.zeros((num_boards, 3), dtype="float64")

    if board_observations.rotation_vectors is not None and board_observations.translation_vectors is not None:
        rvecs_all = board_observations.rotation_vectors
        tvecs_all = board_observations.translation_vectors
        for board_num in range(num_boards):
            point_id = np.where(ids == board_num)[0][0]
            cam_ids_possible = np.where(~np.isnan(points_2d[:, point_id, 0]))[0]
            cam_id = (np.random if rng is None else rng).choice(cam_ids_possible)
            M_cam = build_transformation_matrix(
                cameras[cam_id].extrinsics.rodrigues_vector,
                cameras[cam_id].extrinsics.translation,
            )
            M_board_cam = build_transformation_matrix(rvecs_all[cam_id, point_id], tvecs_all[cam_id, point_id])
            M_board = np.linalg.inv(M_cam) @ M_board_cam
            rvec, tvec = get_rtvec(M_board)
            rvecs[board_num] = rvec
            tvecs[board_num] = tvec

    x0 = np.zeros(total_cam_params + points_3d.size + total_board_params)
    x0[:total_cam_params] = cam_params
    x0[total_cam_params: total_cam_params + points_3d.size] = points_3d.ravel()

    if board_observations is not None:
        board_start = total_cam_params + points_3d.size
        x0[board_start: board_start + num_boards * 3] = rvecs.ravel()
        x0[board_start + num_boards * 3: board_start + num_boards * 6] = tvecs.ravel()

    return x0, num_camera_params


def _largest_connected_set(
        camera_ids: list[CameraIdString],
        connections: dict[tuple[CameraIdString, CameraIdString], int],
) -> list[CameraIdString]:
    """The largest set of cameras that shared board views connect; of equal sets, the set of the first camera."""
    sets: list[list[CameraIdString]] = []
    for camera_id in camera_ids:
        if any(camera_id in found for found in sets):
            continue
        found, pending = [camera_id], [camera_id]
        while pending:
            current = pending.pop()
            for a, b in connections:
                if a == current and b not in found:
                    found.append(b)
                    pending.append(b)
        sets.append(sorted(found, key=camera_ids.index))
    return max(sets, key=len)


def calibrate_cameras_from_rows(
        cameras: list[CameraModel],
        all_rows: list[list[dict[str, Any]]],
        board: CharucoBoardDefinition,
        rng: np.random.Generator | None = None,
) -> tuple[float, list, list, dict[CameraIdString, str]]:
    """Calibrate cameras from charuco board observation rows.

    A camera that sees too little of the board is left out: no frame with at least 7 corners, no frame with a board
    pose, or not in the largest set of cameras that share board views. Mutates the cameras that stay in place.
    Returns (reprojection_error, merged_rows, charuco_frame_numbers, left_out) with left_out camera id -> reason.
    Raises CalibrationRecordingError when fewer than two cameras stay.
    """
    num_cameras = len(cameras)
    if len(all_rows) != num_cameras:
        raise ValueError(
            f"Detection count ({len(all_rows)}) != camera count ({num_cameras})"
        )

    logger.info(f"Calibrating {num_cameras} cameras")
    for cam_idx, (rows, camera) in enumerate(zip(all_rows, cameras)):
        logger.info(f"Camera {cam_idx} ({camera.id}): {len(rows)} observation frames")
        if camera.image_size is None:
            raise ValueError(f"Camera '{camera.id}' has no image size")

    left_out: dict[CameraIdString, str] = {}
    logger.info("Initializing camera intrinsics...")
    for cam_idx, (rows, camera) in enumerate(zip(all_rows, cameras)):
        objp, imgp = charuco_board_ops.get_all_calibration_points(board, rows, min_points=1)
        mixed = [(o, i) for (o, i) in zip(objp, imgp) if len(o) >= 7]
        if len(mixed) == 0:
            most = max((len(points) for points in imgp), default=0)
            left_out[CameraIdString(camera.id)] = (
                "it never saw the board" if most == 0 else
                f"it never saw more than {most} corner{'' if most == 1 else 's'} of the board at once, and it needs 7"
            )
            logger.info(f"  Camera {cam_idx}: {len(imgp)} of {len(rows)} frames contain corners, at most {most} in a frame")
            continue
        logger.info(f"  Camera {cam_idx}: {len(mixed)} usable frames")
        objp, imgp = zip(*mixed)
        matrix = cv2.initCameraMatrix2D(objp, imgp, tuple(camera.image_size))
        camera.intrinsics.fx = float(matrix[0, 0])
        camera.intrinsics.fy = float(matrix[1, 1])
        camera.intrinsics.cx = float(matrix[0, 2])
        camera.intrinsics.cy = float(matrix[1, 2])

    logger.info("Estimating board poses...")
    for i, (row, cam) in enumerate(zip(all_rows, cameras)):
        if cam.id in left_out:
            continue
        all_rows[i] = charuco_board_ops.estimate_pose_rows(board, cam, row)
        valid_poses = sum(1 for r in all_rows[i] if r.get("rvec") is not None and r.get("tvec") is not None)
        if valid_poses == 0:
            left_out[CameraIdString(cam.id)] = "no frame shows the board clearly enough to find its position"
            continue
        logger.info(f"  Camera {i} ({cam.id}): {valid_poses}/{len(row)} frames have valid board pose")

    # The pose graph must be connected: keep the largest set of cameras that share board views.
    kept = [index for index, camera in enumerate(cameras) if camera.id not in left_out]
    if len(kept) >= 2:
        kept_ids = [CameraIdString(cameras[index].id) for index in kept]
        kept_rows = [all_rows[index] for index in kept]
        rtvecs = extract_roration_translation_vectors(merge_rows(all_rows=kept_rows, camera_ids=kept_ids), camera_ids=kept_ids)
        stays = _largest_connected_set(kept_ids, get_connections(rtvecs, kept_ids))
        for camera_id in kept_ids:
            if camera_id not in stays:
                left_out[camera_id] = f"it never saw the board at the same time as camera{'' if len(stays) == 1 else 's'} {', '.join(stays)}"
        kept = [index for index in kept if cameras[index].id in stays]
    if len(kept) < 2:
        usable = [cameras[index].id for index in kept]
        raise CalibrationRecordingError(
            "Calibration needs at least two cameras that see the board, and "
            f"{f'only camera {usable[0]}' if usable else 'no camera'} can be used. "
            f"{' '.join(f'Camera {camera_id}: {reason}.' for camera_id, reason in left_out.items())} "
            "Show the board to at least two cameras at the same time, and record again. "
            "If the cameras did see it, check the board settings."
        )
    for camera_id, reason in left_out.items():
        logger.warning(f"Calibration leaves out camera '{camera_id}': {reason}")
    cameras = [cameras[index] for index in kept]
    all_rows = [all_rows[index] for index in kept]

    charuco_frames = [f["framenum"][1] for f in all_rows[0]]

    logger.info("Merging observations across cameras...")
    cam_ids = camera_ids_from_camera_models(cameras)
    merged = merge_rows(all_rows=all_rows, camera_ids=cam_ids)

    image_points, board_observations = extract_points(merged, board, camera_ids=cam_ids, min_cameras=2)
    logger.info(f"Extracted points: shape={image_points.shape}")

    logger.info("Initializing camera extrinsics...")
    rtvecs = extract_roration_translation_vectors(merged, camera_ids=cam_ids)

    connections = get_connections(rtvecs, cam_ids)
    for (cam_a, cam_b), count in sorted(connections.items()):
        if cam_a < cam_b:
            logger.info(f"  {cam_a} <-> {cam_b}: {count} shared frames")

    rvecs, tvecs = get_initial_extrinsics(rtvecs, camera_ids=cam_ids)
    apply_extrinsics(cameras, rvecs, tvecs)

    logger.info("Starting iterative bundle adjustment...")
    error = iterative_bundle_adjustment(cameras, image_points, board_observations, error_threshold=1.0, rng=rng)
    logger.info(f"Calibration complete — final error: {error:.4f}")

    return error, merged, charuco_frames, left_out
