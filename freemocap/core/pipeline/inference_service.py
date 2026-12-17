"""Application-owned inference scheduling: one skellytracker pipeline run for each client."""

import multiprocessing
from contextlib import nullcontext
from time import perf_counter
from freemocap.core.pipeline.performance_report import PerformanceReport
from collections import deque
from collections.abc import Callable, Mapping
from concurrent.futures import CancelledError, Future
from dataclasses import dataclass, field
from enum import StrEnum
from multiprocessing.sharedctypes import Synchronized
from threading import Condition
from typing import Any


import numpy as np
from numpy.typing import NDArray
from skellycam.core.ipc.process_management.managed_worker import WorkerMode
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry
from skellytracker.core.data_primitives.observation import Observation

from freemocap.core.tracking.pipeline_runs import RTMW_MIN_SCORE, RUNNING_MODES, observations_from_results, start_detector_run


class InferenceMode(StrEnum):
    REALTIME = "realtime"
    POSTHOC = "posthoc"


@dataclass(frozen=True, slots=True)
class InferenceRegistration:
    """One camera group (realtime) or one recording (posthoc), and the detector choice of its run."""

    pipeline_id: str
    mode: InferenceMode
    detector_type: str
    camera_ids: tuple[str, ...]
    shutdown_flag: Synchronized
    execution_provider: str | None = None
    rtmpose_confidence_threshold: float = RTMW_MIN_SCORE
    rtmpose_pipeline: str = "default"
    execution_device: str | None = None
    timing_sink: Callable[[dict], None] | None = None
    """Gets the run's skellytracker timing header and span events on the inference thread, inside `pipeline.run`; keep it cheap."""
    legacy_tracker_benchmark: bool = False  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
    preprocess: str = "auto"
    """skellytracker's `start_pipeline(preprocess=...)`: `auto`, `cpu` or `gpu`; skellytracker refuses another value."""


@dataclass(frozen=True, slots=True)
class InferenceRequest:
    """Images must remain unchanged until the returned future is terminal.

    An image is a BGR array or the bytes of one JPEG. `timestamps_ms` holds the time of each camera's frame: its
    arrival time in realtime, the recording time in posthoc. `rotations_deg` holds the clockwise turn of each camera's
    image that skellytracker applies; None turns no image.
    """

    frame_number: int
    images: dict[str, NDArray[np.uint8] | bytes]
    timestamps_ms: Mapping[str, float | int]
    performance: PerformanceReport | None = None
    rotations_deg: Mapping[str, int] | None = None


@dataclass(slots=True)
class PendingInference:
    request: InferenceRequest
    submitted_at: float = field(default_factory=perf_counter)
    result: Future[dict[str, Observation]] = field(default_factory=Future)


@dataclass(eq=False)
class InferenceClient:
    registration: InferenceRegistration
    _service: "InferenceService"
    _pending: PendingInference | None = None
    _active: PendingInference | None = None
    _run: Any = None
    _last_frame: int = -1
    _closed: bool = False
    failure: Exception | None = None
    provider_status: tuple = ()
    run_record: dict | None = None
    """The `start_detector_run` record of the client's run, with each model as the run reports it; None before it starts."""
    _startup_ready: bool = False

    def submit(self, request: InferenceRequest) -> Future[dict[str, Observation]]:
        return self._service.submit(client=self, request=request)

    def close(self) -> None:
        self._service.release(client=self)


class InferenceService:
    """One managed execution thread; at most one outstanding request per client.

    Round-robin within each mode. After three realtime requests, ready posthoc
    work receives a turn. Requests are never combined across clients. Source
    adapters select the newest live frame before submitting; posthoc adapters
    submit every ordinal. Each client's run starts and closes on this thread.
    """

    def __init__(self, *, worker_registry: WorkerRegistry) -> None:
        self._condition = Condition()
        self._clients: deque[InferenceClient] = deque()
        self._shutdown = multiprocessing.Value("b", False)
        self._closed = False
        self._realtime_streak = 0
        self._startup_records: dict[str, dict] = {}
        self.worker = worker_registry.create_worker(
            shutdown_flag=self._shutdown, worker_mode=WorkerMode.THREAD,
            target=self._run, name="SharedInference", log_queue=None,
        )

    def start(self) -> None:
        self.worker.start()

    def register(self, registration: InferenceRegistration) -> InferenceClient:
        with self._condition:
            if self._closed or self._shutdown.value or not self.worker.is_alive():
                raise RuntimeError("Inference service is not running")
            if any(client.registration.pipeline_id == registration.pipeline_id and not client._closed
                   for client in self._clients):
                raise ValueError(f"Inference already registered for pipeline {registration.pipeline_id}")
            client = InferenceClient(registration=registration, _service=self)
            self._clients.append(client)
            self._record_startup(client, "waiting_for_frames", "Waiting for the first camera frame")
            return client

    def _record_startup(self, client: InferenceClient, phase: str, message: str, error: str | None = None) -> None:
        with self._condition:
            now = perf_counter()
            previous = self._startup_records.get(client.registration.pipeline_id)
            self._startup_records[client.registration.pipeline_id] = {
                "phase": phase, "message": message, "error": error,
                "started": previous["started"] if previous else now,
                "phase_started": now,
                "finished": now if phase in ("running", "failed") else None,
            }
            while len(self._startup_records) > 32:
                self._startup_records.pop(next(iter(self._startup_records)))

    def startup_status(self, pipeline_id: str) -> dict | None:
        """Read startup progress without querying a native model or waiting on it."""
        with self._condition:
            record = self._startup_records.get(pipeline_id)
            if record is None:
                return None
            now = record["finished"] or perf_counter()
            return {"status": "failed" if record["error"] else ("ready" if record["phase"] == "running" else "running"),
                    "phase": record["phase"], "message": record["message"], "error": record["error"],
                    "elapsed_seconds": now - record["started"],
                    "phase_elapsed_seconds": now - record["phase_started"]}

    def startup_failure(self, pipeline_id: str) -> Exception | None:
        """The error that ended the run of a client, or None; kept with its startup record."""
        with self._condition:
            record = self._startup_records.get(pipeline_id)
            return record.get("failure") if record is not None else None

    def has_result(self, pipeline_id: str) -> bool:
        """Lightweight frame-delivery gate; no snapshot allocation or native call."""
        with self._condition:
            record = self._startup_records.get(pipeline_id)
            return record is not None and record["phase"] == "running"

    @staticmethod
    def _start_run(client: InferenceClient):
        registration = client.registration
        if registration.legacy_tracker_benchmark:  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
            if registration.mode != InferenceMode.REALTIME:  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
                raise ValueError("The legacy tracker benchmark runs in real-time processing only")  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
            if registration.detector_type != "rtmpose":  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
                raise ValueError("The legacy tracker benchmark runs YOLOX and RTMW; choose the RTMPose detector")  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
            from freemocap.core.tracking.legacy_tracker_run import legacy_ep_choice, start_legacy_run  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
            return start_legacy_run(camera_ids=registration.camera_ids, pipeline_id=registration.pipeline_id,  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
                                    execution_provider=legacy_ep_choice(registration.execution_provider),  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
                                    selected_provider=registration.execution_provider, timing_sink=registration.timing_sink)  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark).
        run, record = start_detector_run(
            detector_type=registration.detector_type, camera_ids=registration.camera_ids,
            running_mode=RUNNING_MODES[registration.mode.value],
            execution_provider=registration.execution_provider,
            execution_device=registration.execution_device, timing_sink=registration.timing_sink,
            preprocess=registration.preprocess, rtmpose_pipeline=registration.rtmpose_pipeline)
        # The record must hold JSON values only; skellytracker gives `cpu_op_types` as a tuple.
        models = {node: {key: list(value) if isinstance(value, tuple) else value for key, value in model.items()}
                  for node, model in run.models.items()}
        return run, tuple({"node": node, **model} for node, model in models.items()), {**record, "models": models}

    def submit(self, *, client: InferenceClient, request: InferenceRequest) -> Future[dict[str, Observation]]:
        with self._condition:
            if client._service is not self or client._closed or self._closed or self._shutdown.value:
                raise RuntimeError("Inference client is closed")
            if client.registration.shutdown_flag.value:
                raise CancelledError("Pipeline stopped")
            if client._pending is not None or client._active is not None:
                raise RuntimeError("Wait for the outstanding inference request before submitting another")
            if not request.images or request.frame_number <= client._last_frame:
                raise ValueError("Inference requires nonempty images and increasing frame numbers")
            if request.timestamps_ms.keys() != request.images.keys():
                raise ValueError("Inference requires one timestamp for each camera image")
            if client.registration.mode == InferenceMode.POSTHOC and request.frame_number != client._last_frame + 1:
                raise ValueError("Posthoc inference requires consecutive frame numbers starting at zero")
            pending = PendingInference(request=request)
            client._last_frame = request.frame_number
            client._pending = pending
            self._condition.notify_all()
            return pending.result

    def release(self, *, client: InferenceClient) -> None:
        with self._condition:
            if client._service is not self:
                raise ValueError("Inference client belongs to another service")
            client._closed = True
            if client._pending is not None:
                client._pending.result.cancel()
                client._pending = None
            self._condition.notify_all()

    def _select(self) -> InferenceClient | None:
        ready = [client for client in self._clients if client._pending is not None and not client._closed]
        posthoc = [client for client in ready if client.registration.mode == InferenceMode.POSTHOC]
        realtime = [client for client in ready if client.registration.mode == InferenceMode.REALTIME]
        candidates = posthoc if posthoc and (self._realtime_streak >= 3 or not realtime) else realtime
        if not candidates:
            return None
        client = candidates[0]
        self._clients.remove(client)
        self._clients.append(client)
        self._realtime_streak = self._realtime_streak + 1 if client.registration.mode == InferenceMode.REALTIME else 0
        return client

    def _run(self) -> None:
        from skellytracker.core.pipelines import Frame
        try:
            while not self._shutdown.value:
                with self._condition:
                    retired = [client for client in self._clients
                               if client._closed or client.registration.shutdown_flag.value]
                    for client in retired:
                        self.release(client=client)
                        self._clients.remove(client)
                    client = self._select()
                    pending = client._pending if client is not None else None
                    if client is not None:
                        client._pending = None
                        client._active = pending
                for retired_client in retired:
                    if retired_client._run is not None:
                        retired_client._run.close()
                if client is None or pending is None:
                    with self._condition:
                        # Submission and retirement can occur while runs are closed.
                        # Check the queue under the condition lock before sleeping.
                        if not self._shutdown.value and not any(
                            item._pending is not None or item._closed or item.registration.shutdown_flag.value
                            for item in self._clients
                        ):
                            self._condition.wait(timeout=0.05)
                    continue
                if not pending.result.set_running_or_notify_cancel():
                    with self._condition:
                        client.registration.shutdown_flag.value = True
                        client._closed = True
                        client._active = None
                    continue
                try:
                    if client._closed or client.registration.shutdown_flag.value:
                        raise CancelledError("Pipeline stopped before inference")
                    performance = pending.request.performance
                    if performance is not None:
                        performance.record("inference.queue_wait", perf_counter() - pending.submitted_at)
                    if client._run is None:
                        self._record_startup(client, "loading_models", "Loading tracking models")
                        with performance.measure("inference.session_setup") if performance is not None else nullcontext():
                            client._run, statuses, record = self._start_run(client)
                            with self._condition:
                                client.provider_status = statuses
                                client.run_record = record
                            self._record_startup(client, "waiting_for_first_result", "Processing the first camera frame")
                    request = pending.request
                    with performance.measure(f"inference.process_batch.images={len(request.images)}") if performance is not None else nullcontext():
                        results = client._run.process_batch({
                            camera: Frame(image, frame_index=request.frame_number, timestamp_ms=request.timestamps_ms[camera],
                                          rotation_deg=request.rotations_deg[camera] if request.rotations_deg else None)
                            for camera, image in request.images.items()})
                        observations = results if client.registration.legacy_tracker_benchmark else observations_from_results(  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark): keep only the observations_from_results call.
                                                                 results, client._run.output_schema,
                                                                 client.registration.detector_type,
                                                                 client.registration.rtmpose_confidence_threshold)
                    if observations.keys() != pending.request.images.keys():
                        raise ValueError("Inference results do not match the requested sources")
                    if any(observation.frame_number != pending.request.frame_number for observation in observations.values()):
                        raise ValueError("Inference results do not match the requested frame number")
                except Exception as error:
                    self._record_startup(client, "failed", "Tracking startup or processing failed", str(error))
                    with self._condition:
                        self._startup_records[client.registration.pipeline_id]["failure"] = error
                    client.registration.shutdown_flag.value = True
                    with self._condition:
                        client._active = None
                        client._closed = True
                        client.failure = error
                        pending.result.set_exception(error)
                else:
                    if not client._startup_ready:
                        self._record_startup(client, "running", "Tracking is producing results")
                        client._startup_ready = True
                    with self._condition:
                        client._active = None
                        if client._closed or client.registration.shutdown_flag.value:
                            pending.result.set_exception(CancelledError("Pipeline stopped during inference"))
                        else:
                            pending.result.set_result(observations)
        finally:
            with self._condition:
                self._closed = True
                for client in self._clients:
                    client.registration.shutdown_flag.value = True
                    client._closed = True
                    client.failure = RuntimeError("Shared inference service stopped")
                    for pending in (client._pending, client._active):
                        if pending is not None and not pending.result.done():
                            pending.result.set_exception(client.failure)
                remaining = list(self._clients)
                self._clients.clear()
                self._condition.notify_all()
            for client in remaining:
                if client._run is not None:
                    client._run.close()

    def provider_status(self) -> list[dict]:
        """Read immutable startup diagnostics without touching native sessions."""
        with self._condition:
            return [{"pipeline_id": client.registration.pipeline_id,
                     "mode": client.registration.mode.value,
                     "requested_provider": client.registration.execution_provider,
                     "models": [dict(model) for model in client.provider_status]}
                    for client in self._clients if not client._closed]

    def cpu_fallbacks(self) -> list:
        """Each open run of this service that started on the CPU because Auto's GPU EP did not start."""
        from freemocap.core.streaming.message_model import CpuFallback
        with self._condition:
            return [CpuFallback(pipeline_id=client.registration.pipeline_id, mode=client.registration.mode.value,
                                **fallback)
                    for client in self._clients if not client._closed
                    for fallback in [((client.run_record or {}).get("execution") or {}).get("cpu_fallback")] if fallback]

    def close(self) -> None:
        with self._condition:
            self._closed = True
            self._shutdown.value = True
            self._condition.notify_all()
        self.worker.mark_stopping()
        self.worker.join(timeout=10.0)
        if self.worker.is_alive():
            raise RuntimeError("Inference is still executing native code; service shutdown did not finish")
