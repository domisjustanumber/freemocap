from freemocap.core.pipeline.posthoc.calibration_pipeline import CalibrationPipeline
"""
Top-level FreemocapApplication: owns the camera group manager, the realtime and
posthoc pipeline managers, and the worker registry, and orchestrates recording and
calibration/mocap pipeline operations.
"""
import logging
import multiprocessing
import asyncio
from freemocap.core.recording.recording_access import RecordingAccess
from collections.abc import Sequence
from dataclasses import dataclass, field, replace
from multiprocessing.sharedctypes import Synchronized

from fastapi import FastAPI
from skellycam.core.camera.config.camera_config import CameraConfigs
from skellycam.core.camera_group.camera_group_manager import CameraGroupManager, get_or_create_camera_group_manager
from freemocap.core.pipeline.realtime.capture_group import CaptureGroup
from skellycam.core.ipc.process_management.worker_registry import WorkerRegistry
from skellycam.core.recorders.videos.recording_info import RecordingInfo
from skellycam.core.types.type_overloads import CameraIdString

from freemocap.core.pipeline.inference_service import InferenceService
from freemocap.core.pipeline.posthoc.mocap_pipeline import MocapPipeline
from freemocap.core.pipeline.posthoc.posthoc_pipeline_manager import PosthocPipelineManager
from freemocap.core.pipeline.posthoc.sync_job import SyncJob
from freemocap.core.pipeline.posthoc.sync_job_manager import SyncJobManager
from freemocap.core.pipeline.realtime.realtime_aggregator_node import RealtimePipelineConfig
from freemocap.core.pipeline.realtime.realtime_pipeline import RealtimePipeline, with_calibration_cleared
from freemocap.core.tasks.calibration.shared.calibration_paths import get_last_successful_calibration_toml_path
from freemocap.core.pipeline.realtime.realtime_pipeline_manager import RealtimePipelineManager
from freemocap.core.pipeline.realtime.startup_status import RealtimeStartupStatus
from freemocap.core.tasks.calibration.calibration_task_config import PosthocCalibrationPipelineConfig
from freemocap.core.tasks.mocap.mocap_task_config import PosthocMocapPipelineConfig
from freemocap.core.types.type_overloads import FrameNumberInt
from freemocap.core.pipeline.posthoc.progress_messages import PipelineProgressMessage
from freemocap.pubsub.pubsub_topics import AggregationNodeOutputMessage  # noqa: TC001 — beartype resolves the get_latest_aggregator_outputs return annotation at runtime
from skelly_synchronize.core.models import SyncRequest
from freemocap.core.streaming.outputs.manager import StreamingOutputManager
from freemocap.core.streaming.pipeline_timing_relay import PipelineTimingRelay
from freemocap.core.streaming.message_model import PipelineHold
from freemocap.core.tracking.execution_providers import apply_check_rule
from freemocap.core.tracking.model_download import ModelDownloadManager
from freemocap.system.certify.ep_packs import EpPackManager
from freemocap.system.certify.checks import QuickCheckManager, refuse_unavailable_execution_provider

logger = logging.getLogger(__name__)


class RealtimeStartupConfigurationError(ValueError):
    """Requested realtime settings cannot safely start through this path."""


class RealtimeStartupStopped(RuntimeError):
    """The request stopped at a safe lifecycle boundary, not inside native work."""


async def _drain_realtime_operation(operation: asyncio.Task):
    """Retain ownership through repeated cancellation; native calls are not killed."""
    while not operation.done():
        try:
            await asyncio.shield(operation)
        except asyncio.CancelledError:
            continue
    return operation.result()


def _most_recent_calibration_mtime() -> float | None:
    try:
        return get_last_successful_calibration_toml_path().stat().st_mtime
    except FileNotFoundError:
        return None


@dataclass
class FreemocapApplication:
    global_kill_flag: Synchronized
    inference_service: InferenceService
    worker_registry: WorkerRegistry
    realtime_pipeline_manager: RealtimePipelineManager
    posthoc_pipeline_manager: PosthocPipelineManager
    sync_job_manager: SyncJobManager
    camera_group_manager: CameraGroupManager
    quick_checks: QuickCheckManager
    ep_packs: EpPackManager = field(init=False)
    model_downloads: ModelDownloadManager = field(default_factory=ModelDownloadManager, init=False)
    streaming_outputs: StreamingOutputManager = field(init=False)
    pipeline_timing_relay: PipelineTimingRelay = field(init=False)
    startup_status: RealtimeStartupStatus = field(default_factory=RealtimeStartupStatus, init=False)
    _realtime_lifecycle_lock: asyncio.Lock = field(default_factory=asyncio.Lock, init=False, repr=False)
    _realtime_startup_operation: asyncio.Task | None = field(default=None, init=False, repr=False)
    _realtime_stop_task: asyncio.Task | None = field(default=None, init=False, repr=False)
    _startup_pipeline_owned: bool = field(default=False, init=False, repr=False)
    _recording_info: RecordingInfo | None = field(default=None, init=False, repr=False)
    calibration_cleared: bool = field(default=False, init=False)
    """The user cleared the live calibration (ADR-3C92). Kept in memory only: a server restart ends it."""
    _cleared_calibration_mtime: float | None = field(default=None, init=False, repr=False)
    camera_names: dict = field(default_factory=dict, init=False, repr=False)
    """The last name of each camera that an open group showed: the wedge refusal names a camera with it when
    skellycam's `wedged_camera_ids()` gives no name."""

    def __post_init__(self) -> None:
        from freemocap.core.streaming.outputs.registry import builtin_protocols
        from freemocap.core.streaming.outputs.source import RuntimeOutputSource
        self.streaming_outputs = StreamingOutputManager(
            source=RuntimeOutputSource(self), protocols=builtin_protocols())
        self.ep_packs = EpPackManager(quick_checks=self.quick_checks)
        self.pipeline_timing_relay = PipelineTimingRelay(camera_group_manager=self.camera_group_manager)

    @classmethod
    def create(cls, fastapi_app: FastAPI) -> "FreemocapApplication":
        global_kill_flag = fastapi_app.state.global_kill_flag
        worker_registry = fastapi_app.state.worker_registry
        access = RecordingAccess()
        fastapi_app.state.recording_access = access

        # Certify off (no relay address): no quick check is needed for an EP, and no camera model is asked about.
        certify_on = apply_check_rule()
        inference_service = InferenceService(worker_registry=worker_registry)
        inference_service.start()
        camera_group_manager = get_or_create_camera_group_manager(app=fastapi_app)
        # The gate of an unchecked camera model (skellycam's certify gate, host-api 6b; ADR-E9BT): its 409
        # `camera-unchecked` opens the pop-up of the UI. It is off by default; a certify child keeps it off.
        camera_group_manager.ask_unchecked = certify_on
        return cls(
            inference_service=inference_service,
            global_kill_flag=global_kill_flag,
            worker_registry=worker_registry,
            realtime_pipeline_manager=RealtimePipelineManager(
                inference_service=inference_service,                worker_registry=worker_registry,
            ),
            posthoc_pipeline_manager=PosthocPipelineManager(
                access=access,
                inference_service=inference_service,                global_kill_flag=global_kill_flag,
                worker_registry=worker_registry,
            ),
            sync_job_manager=SyncJobManager(
                global_kill_flag=global_kill_flag,
                worker_registry=worker_registry,
            ),
            camera_group_manager=camera_group_manager,
            quick_checks=QuickCheckManager(global_kill_flag=global_kill_flag, worker_registry=worker_registry),
        )

    @property
    def should_continue(self) -> bool:
        return not self.global_kill_flag.value

    async def start_recording_all(self, recording_info: RecordingInfo) -> None:
        with self.quick_checks.admit("recording"):
            await self.camera_group_manager.start_recording_all_groups(
                recording_info=recording_info,
            )
            self._recording_info = recording_info

    async def stop_recording_all(self) -> RecordingInfo | None:
        take_summaries = await self.camera_group_manager.stop_recording_all_groups()
        if len(take_summaries) == 0:
            logger.warning("No recordings were stopped.")
            return None
        if len(take_summaries) > 1:
            raise NotImplementedError(
                "Stopping multiple recordings at once is not supported yet."
            )
        # shortcut: SkellyCam returns a TakeSummary, not a RecordingInfo; give back the one passed at start until
        # SkellyCam says how a take maps to a RecordingInfo.
        return self._recording_info

    def set_calibration_cleared(self, cleared: bool) -> None:
        """The user clears the live calibration, or loads or selects one. Each running pipeline takes the value."""
        self.calibration_cleared = cleared
        self._cleared_calibration_mtime = _most_recent_calibration_mtime() if cleared else None
        for pipeline in [pipeline for pipeline in list(self.realtime_pipeline_manager.pipelines.values()) if pipeline.alive]:
            pipeline.set_calibration_cleared(cleared)

    def end_calibration_clear_after_new_calibration(self) -> None:
        """The application collector calls this: a new successful calibration ends the clear and loads by itself."""
        if not self.calibration_cleared or _most_recent_calibration_mtime() == self._cleared_calibration_mtime:
            return
        logger.info("A new calibration ends the clear of the live calibration")
        self.calibration_cleared = False
        self._cleared_calibration_mtime = None
        for pipeline in [pipeline for pipeline in list(self.realtime_pipeline_manager.pipelines.values()) if pipeline.alive]:
            try:
                pipeline.set_calibration_cleared(False)
            except Exception:  # an error of one pipeline must not stop the collector of the server
                logger.exception(f"RealtimePipeline [{pipeline.id}]: could not end the clear of the calibration")

    async def create_or_update_realtime_pipeline(
            self,
            camera_configs: CameraConfigs,
            pipeline_config: RealtimePipelineConfig,
            realtime_camera_ids: list[CameraIdString] | None = None,
            unchecked: str | None = None,
            not_now_models: Sequence[dict] = (),
    ) -> RealtimePipeline:
        """`unchecked` ("not-now") and `not_now_models` (`{device, product}`): the answer to the pop-up of an
        unchecked camera model, for skellycam's gate."""
        with self.quick_checks.admit("realtime"):
            return await self._create_or_update_realtime_pipeline(camera_configs, pipeline_config, realtime_camera_ids,
                                                                  unchecked, not_now_models)

    async def _create_or_update_realtime_pipeline(
            self,
            camera_configs: CameraConfigs,
            pipeline_config: RealtimePipelineConfig,
            realtime_camera_ids: list[CameraIdString] | None,
            unchecked: str | None = None,
            not_now_models: Sequence[dict] = (),
    ) -> RealtimePipeline:
        node = pipeline_config.skeleton_inference_node_config
        if pipeline_config.camera_node_config.skeleton_tracking_enabled and not node.legacy_tracker_benchmark:  # Deleted at skellytracker stage 2.4 (legacy tracker benchmark): keep only the first condition.
            from freemocap.core.tracking.pipeline_runs import detector_takes_execution_provider
            if detector_takes_execution_provider(pipeline_config.camera_node_config.detector_type):
                await asyncio.to_thread(refuse_unavailable_execution_provider, node.execution_provider, node.execution_device)
        # Keep the lock until a cancelled caller's actual operation has drained.
        # Cancelling to_thread's await does not stop its native work.
        if self._realtime_stop_task is not None:
            await asyncio.shield(self._realtime_stop_task)
        async with self._realtime_lifecycle_lock:
            self.startup_status.begin()
            self._startup_pipeline_owned = False
            operation = asyncio.create_task(self._apply_realtime_pipeline(
                camera_configs=camera_configs, pipeline_config=pipeline_config,
                realtime_camera_ids=realtime_camera_ids, unchecked=unchecked, not_now_models=not_now_models,
            ))
            self._realtime_startup_operation = operation
            try:
                return await asyncio.shield(operation)
            except asyncio.CancelledError:
                self.startup_status.request_stop()
                try:
                    pipeline = await _drain_realtime_operation(operation)
                except RealtimeStartupStopped:
                    pass
                except Exception as error:
                    logger.error("Realtime startup failed while its caller was stopping: %s", error)
                else:
                    # Cancellation can arrive after creation's final stop check.
                    if self._startup_pipeline_owned:
                        self.startup_status.phase("stopping_pipeline")
                        cleanup = asyncio.create_task(asyncio.to_thread(
                            self.realtime_pipeline_manager.stop_pipeline, pipeline_id=pipeline.id,
                        ))
                        try:
                            await _drain_realtime_operation(cleanup)
                        except Exception as error:
                            self.startup_status.fail(str(error))
                            logger.exception("Cancelled startup pipeline cleanup failed")
                        else:
                            self.startup_status.stopped()
                    else:
                        self.startup_status.stopped("Startup request stopped; the existing pipeline remains running")
                raise
            finally:
                self._realtime_startup_operation = None

    async def stop_realtime_startup(self) -> bool:
        """Record stop intent immediately; completion is reported after cleanup."""
        if not self.startup_status.request_stop():
            return False
        operation = self._realtime_startup_operation
        if operation is None or operation.done():
            if self._startup_pipeline_owned:
                if self._realtime_stop_task is None or self._realtime_stop_task.done():
                    self._realtime_stop_task = asyncio.create_task(self._stop_created_startup_pipeline())
            else:
                self.startup_status.stopped("Startup request stopped; the existing pipeline remains running")
        return True

    async def _stop_created_startup_pipeline(self) -> None:
        async with self._realtime_lifecycle_lock:
            pipeline_id = self.startup_status.snapshot()["pipeline_id"]
            try:
                self.startup_status.phase("stopping_pipeline")
                await asyncio.to_thread(self.realtime_pipeline_manager.stop_pipeline, pipeline_id=pipeline_id)
            except Exception as error:
                self.startup_status.fail(str(error))
                logger.exception("Failed to stop newly created realtime pipeline")
            else:
                self.startup_status.stopped()

    def _check_startup_stop(self) -> None:
        if self.startup_status.stop_requested.is_set():
            raise RealtimeStartupStopped("Realtime startup stopped at a safe boundary")

    async def _apply_realtime_pipeline(
        self, *, camera_configs: CameraConfigs, pipeline_config: RealtimePipelineConfig,
        realtime_camera_ids: list[CameraIdString] | None, unchecked: str | None = None, not_now_models: Sequence[dict] = (),
    ) -> RealtimePipeline:
        try:
            return await self._apply_realtime_pipeline_steps(
                camera_configs=camera_configs, pipeline_config=pipeline_config,
                realtime_camera_ids=realtime_camera_ids, unchecked=unchecked, not_now_models=not_now_models,
            )
        except RealtimeStartupStopped:
            self.startup_status.stopped(
                "Startup request stopped; camera capture and any pre-existing pipeline remain independently managed"
            )
            raise
        except Exception as error:
            self.startup_status.fail(str(error))
            raise

    async def _apply_realtime_pipeline_steps(
        self, *, camera_configs: CameraConfigs, pipeline_config: RealtimePipelineConfig,
        realtime_camera_ids: list[CameraIdString] | None, unchecked: str | None = None, not_now_models: Sequence[dict] = (),
    ) -> RealtimePipeline:
        for pipeline in list(self.realtime_pipeline_manager.pipelines.values()):
            self._check_startup_stop()
            if not pipeline.alive:
                self.startup_status.phase("stopping_pipeline")
                await asyncio.to_thread(self.realtime_pipeline_manager.stop_pipeline, pipeline_id=pipeline.id)
                continue
            self.startup_status.phase("updating_pipeline")
            await asyncio.to_thread(self.realtime_pipeline_manager.update_pipeline_config,
                                    pipeline_id=pipeline.id, new_config=pipeline_config)
            self._check_startup_stop()
            self.startup_status.pipeline_created(pipeline.id)
            return pipeline

        self._check_startup_stop()
        self.startup_status.phase("starting_cameras")
        camera_group, failures, warnings = await self.camera_group_manager.create_or_update_camera_group(
            camera_configs=camera_configs, unchecked=unchecked, not_now_models=not_now_models,
        )
        if failures or warnings:  # the UI shows them from each camera's status in the app state
            logger.warning(f"Camera group started with failures {failures} and warnings {warnings}")
        self._check_startup_stop()
        self.startup_status.phase("starting_pipeline")
        capture = await asyncio.to_thread(CaptureGroup, camera_group, self.global_kill_flag)
        try:
            self._check_startup_stop()
            pipeline = await asyncio.to_thread(
                self.realtime_pipeline_manager.create_pipeline,
                camera_group=capture,
                pipeline_config=with_calibration_cleared(pipeline_config, self.calibration_cleared),
                realtime_camera_ids=realtime_camera_ids,
            )
        except BaseException:
            await asyncio.to_thread(capture.close_transport)
            raise
        self._startup_pipeline_owned = True
        # A clear or its end during the start reached no pipeline.
        await asyncio.to_thread(pipeline.set_calibration_cleared, self.calibration_cleared)
        if self.startup_status.stop_requested.is_set():
            self.startup_status.phase("stopping_pipeline")
            await asyncio.to_thread(self.realtime_pipeline_manager.stop_pipeline, pipeline_id=pipeline.id)
            self._check_startup_stop()
        self.startup_status.pipeline_created(pipeline.id)
        return pipeline

    async def create_posthoc_calibration_pipeline(
            self,
            recording_info: RecordingInfo,
            calibration_config: PosthocCalibrationPipelineConfig,
    ) -> CalibrationPipeline:
        with self.quick_checks.admit("posthoc"):
            return self.posthoc_pipeline_manager.create_calibration_pipeline(
                recording_info=recording_info,
                calibration_config=calibration_config,
            )

    async def create_posthoc_mocap_pipeline(
            self,
            recording_info: RecordingInfo,
            mocap_config: PosthocMocapPipelineConfig,
    ) -> MocapPipeline:
        with self.quick_checks.admit("posthoc"):
            if mocap_config.start_stage == "observations":  # only a tracking run starts an EP
                from freemocap.core.pipeline.dataflow.application_pipeline import resolve_tracking_provider
                await asyncio.to_thread(refuse_unavailable_execution_provider, resolve_tracking_provider(mocap_config),
                                        mocap_config.execution_device)
            return self.posthoc_pipeline_manager.create_mocap_pipeline(
                recording_info=recording_info,
                mocap_config=mocap_config,
            )

    def create_sync_job(self, request: SyncRequest) -> SyncJob:
        """The sync routes admit the start (H1) before staging their copies; see `quick_check_router.admitted`."""
        return self.sync_job_manager.create_job(request=request)

    async def wait_for_realtime_result(self, timeout: float = 0.5) -> None:
        """Yield until at least one realtime pipeline has a processed frame ready.

        Used by the websocket relay for an event-driven wake-up. Falls back immediately when no pipeline is alive (camera-only or idle mode).
        """
        await self.realtime_pipeline_manager.wait_for_any_result_ready(timeout=timeout)

    def get_latest_aggregator_outputs(
            self,
            if_newer_than: FrameNumberInt,
    ) -> list["AggregationNodeOutputMessage"]:
        """The newest aggregator output per live pipeline (standard-stream frame source)."""
        return self.realtime_pipeline_manager.get_latest_aggregator_outputs(
            if_newer_than=if_newer_than,
        )

    def to_state_dict(self) -> dict:
        """Serializable snapshot of observed server state for the websocket APP_STATE message.

        Superset of skellycam's camera-group state plus the realtime pipelines this app
        owns, and the certification state. The websocket relay adds `server_pid` to the envelope.
        """
        cameras = self.camera_group_manager.to_state_dict()
        for group in cameras.get("camera_groups", {}).values():
            self.camera_names |= {camera_id: config["camera_name"] for camera_id, config in group["configs"].items()}
        from skellytracker.core.eps import load_catalog
        from skellytracker.core.errors import EpRequestError

        def names(key: str) -> dict[str, str]:
            try:
                ep = load_catalog().ep(key)
                return {"label": ep["display_name"], "short_name": ep["short_name"]}
            except EpRequestError:
                return {"label": key, "short_name": key}

        providers: dict[str, list[str]] = {}
        for client in self.inference_service.provider_status():
            providers.setdefault(client["pipeline_id"], []).extend(
                model["execution_provider"] for model in client["models"] if model.get("execution_provider"))
        return {
            **cameras,
            "realtime_pipelines": [
                {
                    "id": pipeline.id,
                    "camera_group_id": pipeline.camera_group_id,
                    "camera_ids": list(pipeline.camera_ids),
                    "alive": pipeline.alive,
                    # A start or a stop of realtime processing removes an ended pipeline; nothing removes it when
                    # its camera group closes, so its error goes with the group (a new group has a new id).
                    "error": pipeline.failure if pipeline.camera_group_id in cameras.get("camera_groups", {}) else None,
                    # "cameras_changed": a camera change stopped it, which the client shows as no failure (ADR-C1H1).
                    "stop_cause": pipeline.stop_cause if pipeline.camera_group_id in cameras.get("camera_groups", {}) else None,
                    # The EPs of its loaded models, each once; the toolbar shows them while it runs.
                    "execution_providers": [{"execution_provider": key, **names(key)}
                                            for key in dict.fromkeys(providers.get(pipeline.id, ()))],
                }
                for pipeline in self.realtime_pipeline_manager.pipelines.values()
            ],
            "calibration_cleared": self.calibration_cleared,
            "model_download": self.model_downloads.run,
            "cpu_fallbacks": self.cpu_fallbacks(),
            "certification": self.ep_packs.add_to(self.quick_checks.snapshot(self.pipeline_holds(cameras))),
        }

    def cpu_fallbacks(self) -> list:
        """The realtime and posthoc runs that use the CPU because Auto's GPU EP did not start; a posthoc run by the
        id of its pipeline."""
        posthoc = [replace(fallback, pipeline_id=str(pipeline_id))
                   for pipeline_id, pipeline in list(self.posthoc_pipeline_manager.pipelines.items()) if pipeline.alive
                   for service in list(getattr(pipeline, "inference_services", ())) for fallback in service.cpu_fallbacks()]
        return [*self.inference_service.cpu_fallbacks(), *posthoc]

    def pipeline_holds(self, cameras: dict | None = None) -> tuple[PipelineHold, ...]:
        """Everything that does work and so refuses a quick check (H1): realtime pipelines (a startup in progress
        too), recording, connected cameras without a realtime pipeline, posthoc pipelines, sync and export jobs, and
        starts admitted but not yet listed. CPU work counts too. It must not take the admission lock (H2)."""
        from freemocap.api.http.posthoc import export_jobs
        pipelines = [pipeline for pipeline in list(self.realtime_pipeline_manager.pipelines.values()) if pipeline.alive]
        holds = [PipelineHold("realtime", pipeline.id) for pipeline in pipelines]
        startup = self.startup_status.snapshot()
        if startup["status"] in ("running", "stopping") and startup["pipeline_id"] not in {hold.id for hold in holds}:
            holds.append(PipelineHold("realtime", startup["pipeline_id"] or self.startup_status.task_id or ""))
        groups = (cameras or self.camera_group_manager.to_state_dict()).get("camera_groups", {})
        streaming = {str(pipeline.camera_group_id) for pipeline in pipelines}
        holds += [PipelineHold("recording" if group.get("recording_in_progress") else "cameras", str(group_id))
                  for group_id, group in groups.items()
                  if group.get("recording_in_progress") or str(group_id) not in streaming]
        holds += [PipelineHold("posthoc", str(pipeline_id))
                  for pipeline_id, pipeline in list(self.posthoc_pipeline_manager.pipelines.items()) if pipeline.alive]
        holds += [PipelineHold("sync", str(job_id))
                  for job_id, job in list(self.sync_job_manager.jobs.items()) if job.is_alive]
        holds += [PipelineHold("export", task.task_id.removeprefix("export:"))
                  for task in export_jobs.task_state.snapshot()[1] if task.status in ("queued", "running")]
        listed = {hold.kind for hold in holds}
        holds += [claim for claim in tuple(self.quick_checks.claims) if claim.kind not in listed]
        return tuple(holds)

    # ------------------------------------------------------------------
    # Lifecycle
    # ------------------------------------------------------------------

    def shutdown_all_processing(self) -> None:
        self.quick_checks.shutdown()
        self.ep_packs.shutdown()
        self.model_downloads.shutdown()
        self.realtime_pipeline_manager.shutdown()
        self.posthoc_pipeline_manager.shutdown()
        self.sync_job_manager.shutdown()

    def close(self) -> None:
        self.global_kill_flag.value = True
        try:
            try:
                self.streaming_outputs.close()
            finally:
                self.shutdown_all_processing()
        finally:
            self.inference_service.close()


FREEMOCAP_APP: FreemocapApplication | None = None


def create_freemocap_app(fastapi_app: FastAPI) -> FreemocapApplication:
    global FREEMOCAP_APP
    if FREEMOCAP_APP is not None:
        raise RuntimeError("FreemocapApplication already exists!")
    FREEMOCAP_APP = FreemocapApplication.create(fastapi_app=fastapi_app)
    return FREEMOCAP_APP


def get_freemocap_app() -> FreemocapApplication:
    global FREEMOCAP_APP
    if FREEMOCAP_APP is None:
        raise RuntimeError("FreemocapApplication does not exist!")
    return FREEMOCAP_APP
