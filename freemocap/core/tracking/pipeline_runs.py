"""Start the skellytracker 2.0 pipeline run of a detector choice.

One run serves one realtime camera group (`live`) or one posthoc recording (`video`). The run
is thread-safe: its calls are serial, `close()` from another thread waits for the call that
runs, and two runs can run at the same time on two threads.
"""
from collections.abc import Callable, Mapping, Sequence
from functools import cache
import logging
from typing import Any, Literal

import numpy as np


logger = logging.getLogger(__name__)

PIPELINE_KEYS: dict[str, str] = {
    "rtmpose": "yolox-rtmw-wholebody@skellytracker",
    "mediapipe": "mediapipe-holistic-tasks@skellytracker",
    "mediapipe_hands": "mediapipe-hands-tasks@skellytracker",
}
"""`mediapipe_hands` is realtime only: the posthoc settings do not offer it."""
RtmposePipeline = Literal["default", "high_res"]
RTMPOSE_PIPELINE_KEYS: dict[str, str] = {
    "default": PIPELINE_KEYS["rtmpose"],
    "high_res": "yolox-rtmw-wholebody-high-res@skellytracker",
}
"""The user's RTMPose pipeline choice, as the one skellytracker pipeline it runs; both have the same outputs and points."""
RTMW_NODE = "wholebody"
PERSON_NODE = "person"
BOXES_OUTPUT = "boxes"
HOLISTIC_NODE = "holistic"
HANDS_OUTPUT = "hands"
"""The output key of the hands-only pipeline, and the stage name of its observations."""
HAND_SIDES = ("left", "right")
"""The side names of skellytracker's `side` values 0 and 1."""
RTMW_MIN_SCORE = 0.5
"""The default of the user's RTMW confidence threshold (user T1); a point with a lower score is missing.

The score is skellytracker's calibrated value in [0, 1]: 0.5 is even odds that the point is present and close to
its true position."""
STAGE = "body"
"""The one stage of a converted observation; its point names are the `<group>/<point>` names of the run."""
RUNNING_MODES = {"realtime": "live", "posthoc": "video"}
MODEL_FILES_ABSENT = "Model files not on this system. Download them in the Skeleton detection pipeline row of the settings."
"""The user's text when a run cannot start because model files of its pipeline are absent (ADR-V7Y4)."""
CPU_FALLBACK_FILES_ABSENT = ("Auto chose {label}, which could not start on this system. The CPU provider can run "
                             "instead, but its model files are not on this system. Download them in the Skeleton "
                             "detection pipeline row of the settings.")
"""The user's text when Auto's GPU EP fails to start and the CPU's fp32 model files are absent."""


class ModelFilesAbsentError(RuntimeError):
    """A run cannot start: an ONNX file of its pipeline is not on this system. Its message is `MODEL_FILES_ABSENT`;
    skellytracker's `MissingDependencyError`, with the file names, is its `__cause__`."""


def load_detector_pipeline(detector_type: str, rtmpose_pipeline: RtmposePipeline = "default"):
    """The pipeline config of a detector choice, as skellytracker gives it: its file sets each model and size.
    For RTMPose, `rtmpose_pipeline` selects the pipeline; the other detectors ignore it."""
    from skellytracker.core.pipelines import load_pipeline
    return load_pipeline(RTMPOSE_PIPELINE_KEYS[rtmpose_pipeline] if detector_type == "rtmpose" else PIPELINE_KEYS[detector_type])


@cache
def detector_model_name(detector_type: str, node_id: str, rtmpose_pipeline: RtmposePipeline = "default") -> str:
    """The model that a node of the pipeline of a detector choice runs, from skellytracker's resolved config:
    the catalog key without its source, and the size, e.g. `rtmw-wholebody133-l-256`."""
    from skellytracker.core.pipelines import export_pipeline
    config = load_detector_pipeline(detector_type, rtmpose_pipeline)
    params = next(node["params"] for node in export_pipeline(config, resolved=True)["nodes"] if node["id"] == node_id)
    return f"{params['key'].split('@')[0]}-{params['size']}"


def run_ep_choice(requested: str | None, device: str | None = None) -> tuple[str, dict[str, str] | None, str | None]:
    """The EP key, EP options and device of a run: the user's key and device, or for Auto skellytracker's
    performance recommendation (which ignores `device`).

    skellytracker checks the user's key and device when the run starts and raises `EpRequestError` or
    `EpUnavailableError` for one that it does not have or cannot use.
    """
    from skellytracker.core import eps
    if requested not in (None, "auto"):
        return requested, None, device
    recommendation = eps.recommend("performance")
    chosen = recommendation.chosen
    logger.info("Execution provider %s (device %s) chosen for requested %s", chosen.ep_key, chosen.device_key, requested or "auto")
    return chosen.ep_key, dict(recommendation.options) or None, chosen.device_key


FRAME_TIMING_SPANS = ["pipeline.run", "frame.decode", "frame.upload"]
"""`frame.decode` (JPEG decode) and `frame.upload` (host frame to the GPU) are skellytracker's spans of the frame, before the first node."""


def _with_every_timing_span(config):
    """A copy of the pipeline config with each timing span of its nodes on, `pipeline.run`, and the frame spans."""
    from skellytracker.core.pipelines import list_node_types
    spans = {info.type: info.timing_spans for info in list_node_types()}
    timing_spans = [f"{node.id}.{span}" for node in config.nodes for span in spans[node.type]] + FRAME_TIMING_SPANS
    return config.model_copy(update={"instrumentation": config.instrumentation.model_copy(update={"timing_spans": timing_spans})})


def start_detector_run(*, detector_type: str, camera_ids: Sequence[str], running_mode: str,
                       execution_provider: str | None = None, execution_device: str | None = None,
                       timing_sink: Callable[[dict], None] | None = None, preprocess: str = "auto",
                       rtmpose_pipeline: RtmposePipeline = "default"):
    """Start the run of a detector choice; return it with its record. Give an EP only when the pipeline needs one.

    Auto passes the recommendation's EP options and device too (a precision such as fp16 can need its options).
    The record is what a recording keeps of the run, as skellytracker gives it: the pipeline config as
    `export_pipeline` writes it, the running mode, and the EP the user selected with what the run was asked for.
    A `timing_sink` gets skellytracker's timing header and each span event, on the calling thread after each call;
    with one, every span is on for the whole run, and the record keeps the config without the spans.
    `preprocess` is skellytracker's place of the frame preprocessing (`auto`, `cpu` or `gpu`); the record keeps it.
    `rtmpose_pipeline` is the user's RTMPose pipeline choice (`RTMPOSE_PIPELINE_KEYS`).
    An absent ONNX file raises `ModelFilesAbsentError`; a missing extra raises skellytracker's error unchanged.
    When Auto's GPU EP does not start (`EpUnavailableError`, `SessionCreationError`, `VRAMExhaustionError`), the run
    starts on the CPU and the record's `cpu_fallback` names the GPU EP (key and label); else it is None.
    """
    from skellytracker.core.errors import (
        EpUnavailableError, MissingDependencyError, SessionCreationError, VRAMExhaustionError,
    )
    from skellytracker.core.pipelines import check_pipeline, export_pipeline, start_pipeline
    config = load_detector_pipeline(detector_type, rtmpose_pipeline)
    provider, options, device = (run_ep_choice(execution_provider, execution_device) if check_pipeline(config).needs_execution_provider
                                 else (None, None, None))

    def start(provider, options, device):
        try:
            return start_pipeline(config if timing_sink is None else _with_every_timing_span(config), camera_ids=list(camera_ids),
                                  running_mode=running_mode, execution_provider=provider, ep_options=options, device=device,
                                  preprocess=preprocess, timing_sink=timing_sink)
        except MissingDependencyError as error:
            if error.extra is not None:
                raise
            logger.error("A run cannot start: the model files %s are not on this system (%s)", ", ".join(error.files), error)
            raise ModelFilesAbsentError(MODEL_FILES_ABSENT) from error

    cpu_fallback = None
    try:
        run = start(provider, options, device)
    except (EpUnavailableError, SessionCreationError, VRAMExhaustionError) as error:
        # Only Auto falls back, and only from a GPU EP: an EP chosen by name, and a CPU failure, stop the run.
        if execution_provider not in (None, "auto") or provider in (None, "cpu"):
            raise
        from skellytracker.core.eps import status
        label = next((row.label for row in status().eps if row.key == provider), provider)
        logger.warning("Auto chose %s, which could not start (%s); the run uses the CPU", provider, error)
        try:
            run = start("cpu", None, None)
        except ModelFilesAbsentError as cpu_error:
            raise ModelFilesAbsentError(CPU_FALLBACK_FILES_ABSENT.format(label=label)) from cpu_error
        cpu_fallback = {"execution_provider": provider, "label": label}
        provider, options, device = "cpu", None, None
    record = {"pipeline": export_pipeline(config, resolved=True), "running_mode": running_mode,
              "execution": {"selected": execution_provider, "selected_device": execution_device,
                            "requested": provider, "options": options, "device": device, "preprocess": preprocess,
                            "cpu_fallback": cpu_fallback}}
    return run, record


@cache
def detector_takes_execution_provider(detector_type: str) -> bool:
    """Whether the pipeline of a detector choice runs a model that takes an EP, as skellytracker says."""
    from skellytracker.core.pipelines import check_pipeline
    return check_pipeline(load_detector_pipeline(detector_type)).needs_execution_provider


def _output_schema(detector_type: str) -> dict[str, Any]:
    from skellytracker.core.pipelines import check_pipeline
    return check_pipeline(load_detector_pipeline(detector_type)).output_schema


def _sided(name: str, side: str) -> str:
    """A hands-only point name `hands/<name>` as the point name `{side}_hand/<name>` of the observations."""
    return f"{side}_hand/{name.split('/', 1)[1]}"


def detector_point_names(detector_type: str) -> tuple[str, ...]:
    """The point names of the observations of a detector choice, as `observations_from_results` gives them."""
    schema = _output_schema(detector_type)
    if detector_type == "rtmpose":
        return tuple(schema[RTMW_NODE]["point_names"])
    if detector_type == "mediapipe_hands":
        return tuple(_sided(name, side) for side in HAND_SIDES for name in schema[HANDS_OUTPUT]["point_names"])
    return tuple(schema[HOLISTIC_NODE]["point_names"])


def detector_box_stages(detector_type: str) -> tuple[tuple[str, ...], ...]:
    """The stage paths that carry a box in the observations of a detector choice: RTMW's person box; Holistic has none."""
    return ((STAGE,),) if detector_type == "rtmpose" else ()


@cache
def detector_connections(detector_type: str) -> tuple[tuple[str, str], ...]:
    """The edges between the points of a detector choice, in the names of `detector_point_names`."""
    if detector_type == "mediapipe_hands":
        return tuple((_sided(a, side), _sided(b, side)) for side in HAND_SIDES
                     for a, b in _output_schema(detector_type)[HANDS_OUTPUT]["edges"])
    node = RTMW_NODE if detector_type == "rtmpose" else HOLISTIC_NODE
    return tuple((a, b) for a, b in _output_schema(detector_type)[node]["edges"])


def _person(names, xy, z, score, present) -> tuple[tuple[str, ...], np.ndarray, np.ndarray]:
    """Row 0 as freemocap's `(P, 3)` points and `(P,)` scores; z is 0 for a 2D output; an absent row is all missing."""
    if not present[0]:
        return tuple(names), np.full((len(names), 3), np.nan), np.zeros(len(names))
    depth = np.zeros(len(names)) if z is None else z[0]
    return tuple(names), np.concatenate([xy[0], depth[:, None]], axis=1), score[0].copy()


@cache
def _hand_names(point_names: tuple[str, ...], side: str) -> tuple[str, ...]:
    return tuple(_sided(name, side) for name in point_names)


def _hands_observation(result: Mapping[str, Any]):
    """One `TrackedHand` for each present row of the output `hands`, with the names `{side}_hand/<name>`.

    A present row must have the side 0 or 1; -1 is only on a padding row. The side is the true side on an image that is
    not mirrored, so it is not swapped. The track id stays as skellytracker gives it, local to the camera.
    """
    from skellytracker.core.data_primitives import Keypoints, Observation
    from freemocap.core.tracking.tracked_hand import HandsStageObservation, TrackedHand
    value = result[HANDS_OUTPUT]
    hands = []
    for row in np.flatnonzero(value.present):
        side = int(value.side[row])
        if side not in (0, 1):
            raise ValueError(f"A present row of the output 'hands' has the side {side}; it must be 0 (left) or 1 (right)")
        depth = np.zeros(len(value.point_names)) if value.z is None else value.z[row]
        hands.append(TrackedHand(track_id=int(value.track_ids[row]), handedness=HAND_SIDES[side], keypoints=Keypoints(
            names=_hand_names(tuple(value.point_names), HAND_SIDES[side]),
            xyz=np.concatenate([value.xy[row], depth[:, None]], axis=1), visibility=value.score[row].copy())))
    stage = HandsStageObservation(name=HANDS_OUTPUT, hands=tuple(hands))
    return Observation(frame_number=int(result["frame_index"]), image_size=(result["image_height"], result["image_width"]),
                       stages={HANDS_OUTPUT: stage})


def observations_from_results(results: Mapping[str, Mapping[str, Any]], output_schema: Mapping[str, Any],
                              detector_type: str, rtmw_min_score: float = RTMW_MIN_SCORE) -> dict:
    """The one boundary from a pipeline result to freemocap's observation type, for each camera.

    Points are taken by name from the delivered outputs (`wholebody` or `holistic`). An RTMW
    point with a score below `rtmw_min_score` or no x and y is missing (NaN, score 0); a kept 2D point has z 0.
    Only row 0 (the one person) is read, and only when it is present.
    For `mediapipe_hands` each present row of `hands` is one hand (`_hands_observation`).
    The stored confidence is skellytracker's `score`, in [0, 1]: for RTMW the calibrated chance that the point is
    present and close to the true position (0.5 = even odds), for Holistic the visibility. Its `raw_score` is not stored.
    """
    # shortcut: the observation type is still skellytracker's; the user's answer to V1 sets freemocap's own.
    from skellytracker.core.data_primitives import BoundingBox, Keypoints, Observation, StageObservation
    observations = {}
    for camera_id, result in results.items():
        if detector_type == "mediapipe_hands":
            observations[camera_id] = _hands_observation(result)
            continue
        width, height = result["image_width"], result["image_height"]
        boxes = []
        if detector_type == "rtmpose":
            value = result[RTMW_NODE]
            names, xyz, score = _person(value.point_names, value.xy, value.z, value.score, value.present)
            missing = (score < rtmw_min_score) | ~np.isfinite(xyz[:, :2]).all(axis=1)
            xyz[missing], score[missing] = np.nan, 0.0
            delivered = result[BOXES_OUTPUT]
            if delivered.present[0]:
                # clip, then int(), as the sfn26 crop box was; the pipeline does not clip
                x1, x2 = (int(min(max(0.0, value), width)) for value in delivered.xyxy[0, 0::2])
                y1, y2 = (int(min(max(0.0, value), height)) for value in delivered.xyxy[0, 1::2])
                boxes.append(BoundingBox(x1, y1, x2, y2, float(delivered.score[0])))
            detector_ran = bool(delivered.detector_ran[0])
        else:
            value = result[HOLISTIC_NODE]
            names, xyz, score = _person(value.point_names, value.xy, value.z, value.score, value.present)
            detector_ran = True  # Holistic has no person detector
        stage = StageObservation(name=STAGE, bounding_boxes=boxes, detector_ran=detector_ran,
                                 keypoints=Keypoints(names=tuple(names), xyz=xyz, visibility=score))
        observations[camera_id] = Observation(frame_number=int(result["frame_index"]), image_size=(height, width),
                                              stages={STAGE: stage})
    return observations
