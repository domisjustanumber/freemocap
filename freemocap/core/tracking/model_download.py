"""Download of the model files of the RTMPose pipeline choice, after the user accepts the plan (ADR-4YW3).

skellytracker's `plan_pipeline_download` lists the absent files with no network, and `download_models` downloads them.
The server always downloads from its own fresh plan, filtered to the files that the user ticked: it never takes an
address from a client. One download runs at a time, in a thread, as the EP pack install does (`ep_packs.py`). It takes
no `PipelineHold`, so it blocks no pipeline and no check. Its state rides `model_download` of `app_state` and stays
there after it ends, in memory only.
"""
import dataclasses
import logging
import threading
from dataclasses import dataclass, field, replace

from freemocap.core.streaming.message_model import ModelDownloadRun
from freemocap.core.tracking.pipeline_runs import RTMPOSE_PIPELINE_KEYS, RtmposePipeline, load_detector_pipeline

logger = logging.getLogger(__name__)

ACTIVE_STATES = ("running", "cancelling")
SHUTDOWN_GRACE_SECONDS = 5.0


class DownloadRefused(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status, self.detail = status, {"code": code, "message": message}


def file_name(key: str, filename: str) -> str:
    """The stable name of a model file in the plan and in the consent: `<model key>:<filename>`, the form of
    skellytracker's `no_address`."""
    return f"{key}:{filename}"


def read_plan(rtmpose_pipeline: RtmposePipeline):
    """skellytracker's `ModelDownloadPlan` of the absent files of the pipeline. It uses no network."""
    from skellytracker.core.pipelines import plan_pipeline_download
    return plan_pipeline_download(RTMPOSE_PIPELINE_KEYS[rtmpose_pipeline])


def pipeline_file_names(rtmpose_pipeline: RtmposePipeline) -> set[str]:
    """The name of each file that the pipeline can need, present or absent: each precision of the size of each model."""
    from skellytracker.core.detectors import get_detector
    from skellytracker.core.pipelines import export_pipeline
    names: set[str] = set()
    for node in export_pipeline(load_detector_pipeline("rtmpose", rtmpose_pipeline), resolved=True)["nodes"]:
        if node["type"] == "onnx_model":
            params, entry = node["params"], get_detector(node["params"]["key"])
            names |= {file_name(entry.key, artifact.filename) for artifact in entry.artifacts
                      if artifact.size == params["size"] and params.get("precision") in (None, artifact.precision)}
    return names


def _download(plan, progress, cancel) -> None:
    from skellytracker.core.detectors import download_models
    download_models(plan, progress=progress, cancel=cancel)


@dataclass
class ModelDownloadManager:
    run: ModelDownloadRun | None = None
    """The running download, or how the last one of this server session ended."""
    _lock: threading.Lock = field(default_factory=threading.Lock)
    _cancel: threading.Event = field(default_factory=threading.Event)
    _thread: threading.Thread | None = None

    def start(self, rtmpose_pipeline: RtmposePipeline, consented: list[str]) -> ModelDownloadRun:
        """Download the files of the fresh plan that the user ticked. A ticked file that the plan no longer lists is on
        this system already and is skipped; a ticked name that the pipeline does not have is refused."""
        if not consented:
            raise DownloadRefused(422, "download-no-files", "No file is ticked: tick the files to download.")
        with self._lock:
            if self.run is not None and self.run.state in ACTIVE_STATES:
                raise DownloadRefused(409, "download-running", "A model file download runs. Start again when it ends.")
            plan = read_plan(rtmpose_pipeline)
            planned = {file_name(item.key, item.filename) for item in plan.items}
            unknown = sorted(set(consented) - planned - pipeline_file_names(rtmpose_pipeline))
            if unknown:
                raise DownloadRefused(409, "download-not-in-plan",
                                      f"These files are not files of this pipeline: {', '.join(unknown)}.")
            # download_models reads only `plan.items`, so a copy with the ticked items downloads only those.
            plan = dataclasses.replace(plan, items=tuple(item for item in plan.items
                                                         if file_name(item.key, item.filename) in consented))
            total = None if any(item.bytes is None for item in plan.items) else sum(item.bytes for item in plan.items)
            run = self.run = ModelDownloadRun(rtmpose_pipeline, "running", 0, total)
            self._cancel = threading.Event()
            self._thread = threading.Thread(target=self._work, args=(plan, self._cancel), name="ModelDownload", daemon=True)
            try:
                self._thread.start()
            except BaseException:
                self.run = replace(run, state="failed", error="The system could not start the download.")
                raise
        logger.info("Model file download of the %s pipeline started: %d files", rtmpose_pipeline, len(plan.items))
        return run

    def _work(self, plan, cancel: threading.Event) -> None:
        from skellytracker.core.detectors import DownloadCancelledError
        have: dict[str, int] = {}

        def progress(item, done: int) -> None:
            have[item.filename] = done
            with self._lock:
                self.run = replace(self.run, bytes_done=sum(have.values()), current_file=item.filename)

        try:
            _download(plan, progress, cancel)
            ended = {"state": "done", "downloaded": tuple(file_name(item.key, item.filename) for item in plan.items)}
        except DownloadCancelledError:
            ended = {"state": "cancelled"}
        except Exception as error:  # noqa: BLE001 - the job ends with skellytracker's text and the code of its ArtifactDownloadError
            logger.exception("The model file download failed")
            ended = {"state": "failed", "error": str(error) or type(error).__name__, "error_code": getattr(error, "code", None)}
        with self._lock:
            self.run = replace(self.run, current_file=None, **ended)
        logger.info("Model file download ended: %s", ended["state"])

    def cancel(self) -> ModelDownloadRun | None:
        """Ask a running download to stop; None when none runs. skellytracker stops at its next check of the cancel."""
        with self._lock:
            if self.run is None or self.run.state not in ACTIVE_STATES:
                return None
            self._cancel.set()
            self.run = replace(self.run, state="cancelling")
            return self.run

    def shutdown(self) -> None:
        """Cancel a running download and wait a little; skellytracker keeps the partial file for the next download."""
        self._cancel.set()
        if self._thread is not None:
            self._thread.join(timeout=SHUTDOWN_GRACE_SECONDS)
