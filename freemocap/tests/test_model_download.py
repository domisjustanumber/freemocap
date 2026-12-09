"""The model file download of the RTMPose pipeline choice (ADR-4YW3): the plan route, the consent rule, one job at a time,
cancel, failure, the `model_download` field of `app_state`, and skellytracker's real `download_models` with a stand-in
opener. Nothing here uses the network.

The server rules of the download (ADR-4YW3):

- `GET /freemocap/onnx/model_files?rtmpose_pipeline=` gives `files` (`name`, `filename`, `model`, `size`,
  `precision`, `bytes`, `licence`), `total_bytes`, `hosts`, `no_address` and `complete`, and 422 for an unknown
  choice. `POST /freemocap/onnx/model_files/download` (`rtmpose_pipeline`, `files`) answers 202. `DELETE` of the same
  path asks the job to stop. No answer holds a path or an address.
- The state comes from `plan_pipeline_download` of skellytracker, not from `available`. The files are present only
  when the plan has no item and no `no_address` file. Core keeps no cache of model availability.
- Consent rule: a file name is `<model key>:<filename>`, and the request lists the ticked names. The server
  downloads exactly the items of its own fresh plan whose name the request lists, and never uses an address from a
  client. A ticked file of the pipeline (each precision of the size of each model node) that the plan does not list
  is on this system now, and the server skips it. A ticked name that is not a file of the pipeline gets 409
  `download-not-in-plan`, and nothing starts. A request with no name gets 422 `download-no-files`.
- One download at a time for the app; a second start gets 409 `download-running`. `ModelDownloadManager` runs it in
  a thread with a `threading.Event` cancel. It takes no `PipelineHold`: it does not stop a pipeline, a check or an
  EP pack install, and they do not stop it.
- `app_state.model_download` (`ModelDownloadRun`) has `rtmpose_pipeline`, `state` (`running`, `cancelling`, `done`,
  `failed`, `cancelled`), `bytes_done` and `total_bytes` of the whole job, `current_file`, `error` (the text of
  skellytracker), `error_code` (the `code` of `ArtifactDownloadError`) and `downloaded`. The last state stays, in
  memory only.
- A subset goes to `download_models` as `dataclasses.replace(plan, items=...)`. The job catches the public
  `DownloadCancelledError` of `skellytracker.core.detectors`.
"""
import hashlib
import io
import threading
import time
from pathlib import Path
from types import SimpleNamespace

import cbor2
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from skellytracker.core.detectors import ArtifactDownloadError, DownloadCancelledError, ModelDownloadItem, ModelDownloadPlan

from freemocap.core.streaming.message_model import AppStateMessage, ModelDownloadRun, encode_message
from freemocap.core.tracking import model_download
from freemocap.core.tracking.model_download import ModelDownloadManager, file_name

RTMW = "rtmw-wholebody133@openmmlab-exporter"
FP16, FP32 = "rtmw-wholebody133-l-384_b3_fp16.onnx", "rtmw-wholebody133-l-384_b3_fp32.onnx"
HOST = "huggingface.co"


def _item(filename: str, precision: str, size: int, path: Path = Path("unused.onnx"), url_sha256: str = "0" * 64):
    return ModelDownloadItem(RTMW, "1.1.0", "l-384", precision, filename, f"https://{HOST}/prod/resolve/abc/{filename}",
                             url_sha256, url_sha256, size, path)


def _plan(*items) -> ModelDownloadPlan:
    return ModelDownloadPlan(tuple(items), sum(item.bytes for item in items), (HOST,) if items else (),
                             ((RTMW, "Apache-2.0"),) if items else (), ())


class Downloads:
    """A stand-in for skellytracker's `download_models`: progress in two steps per file, then it waits for `release`."""

    def __init__(self):
        self.release, self.files, self.error = threading.Event(), [], None

    def __call__(self, plan, progress, cancel):
        for item in plan.items:
            progress(item, item.bytes // 2)
            while not (self.release.is_set() or cancel.is_set()):
                time.sleep(0.01)
            if cancel.is_set():
                raise DownloadCancelledError("the download was cancelled")
            if self.error:
                raise self.error
            progress(item, item.bytes)
            self.files.append(item.filename)


@pytest.fixture
def downloads(monkeypatch):
    plans = {"default": _plan(), "high_res": _plan(_item(FP16, "fp16", 100), _item(FP32, "fp32", 200))}
    monkeypatch.setattr(model_download, "read_plan", lambda choice: plans[choice])
    fake = Downloads()
    monkeypatch.setattr(model_download, "_download", fake)
    return fake


def _until_ended(manager, timeout=10.0):
    deadline = time.monotonic() + timeout
    while manager.run.state in model_download.ACTIVE_STATES and time.monotonic() < deadline:
        time.sleep(0.01)
    assert manager.run.state not in model_download.ACTIVE_STATES, "the download did not end"


def _route_client(monkeypatch):
    from freemocap.api.http.onnx.model_files_router import model_files_router
    manager = ModelDownloadManager()
    monkeypatch.setattr("freemocap.app.freemocap_application.get_freemocap_app",
                        lambda: SimpleNamespace(model_downloads=manager))
    app = FastAPI()
    app.include_router(model_files_router)
    return TestClient(app), manager


def test_the_plan_route_gives_the_absent_files_of_each_choice_and_refuses_an_unknown_choice(downloads, monkeypatch):
    client, _ = _route_client(monkeypatch)
    absent = client.get("/onnx/model_files", params={"rtmpose_pipeline": "high_res"}).json()
    assert absent["complete"] is False and absent["total_bytes"] == 300 and absent["hosts"] == [HOST]
    assert absent["files"][0] == {"name": f"{RTMW}:{FP16}", "filename": FP16, "model": RTMW, "size": "l-384",
                                  "precision": "fp16", "bytes": 100, "licence": "Apache-2.0"}
    assert "path" not in absent["files"][0] and "url" not in absent["files"][0]
    present = client.get("/onnx/model_files", params={"rtmpose_pipeline": "default"}).json()
    assert present == {"rtmpose_pipeline": "default", "files": [], "total_bytes": 0, "hosts": [], "no_address": [],
                       "complete": True}
    assert client.get("/onnx/model_files", params={"rtmpose_pipeline": "l-384"}).status_code == 422


def test_a_start_downloads_each_ticked_file_with_moving_bytes_and_ends_done(downloads, monkeypatch):
    client, manager = _route_client(monkeypatch)
    started = client.post("/onnx/model_files/download",
                          json={"rtmpose_pipeline": "high_res", "files": [f"{RTMW}:{FP16}", f"{RTMW}:{FP32}"]})
    assert started.status_code == 202, started.text
    assert started.json()["state"] == "running" and started.json()["total_bytes"] == 300
    deadline = time.monotonic() + 5
    while manager.run.bytes_done == 0 and time.monotonic() < deadline:
        time.sleep(0.01)
    assert (manager.run.bytes_done, manager.run.current_file) == (50, FP16)
    downloads.release.set()
    _until_ended(manager)
    assert downloads.files == [FP16, FP32]
    assert manager.run == ModelDownloadRun("high_res", "done", 300, 300, downloaded=(f"{RTMW}:{FP16}", f"{RTMW}:{FP32}"))


def test_a_subset_downloads_only_the_ticked_files(downloads, monkeypatch):
    client, manager = _route_client(monkeypatch)
    downloads.release.set()
    started = client.post("/onnx/model_files/download", json={"rtmpose_pipeline": "high_res", "files": [f"{RTMW}:{FP32}"]})
    assert started.status_code == 202 and started.json()["total_bytes"] == 200
    _until_ended(manager)
    assert downloads.files == [FP32] and manager.run.downloaded == (f"{RTMW}:{FP32}",)


def test_the_consent_rule_skips_a_present_file_and_refuses_a_name_that_the_pipeline_does_not_have(downloads, monkeypatch):
    client, manager = _route_client(monkeypatch)
    foreign = client.post("/onnx/model_files/download",
                          json={"rtmpose_pipeline": "high_res", "files": [f"{RTMW}:{FP16}", "other@x:other.onnx"]})
    assert foreign.status_code == 409 and foreign.json()["detail"]["code"] == "download-not-in-plan"
    assert "other@x:other.onnx" in foreign.json()["detail"]["message"] and manager.run is None
    # A file of another size of the same model is not a file of this pipeline either.
    other_size = client.post("/onnx/model_files/download",
                             json={"rtmpose_pipeline": "high_res", "files": [f"{RTMW}:rtmw-wholebody133-l-256_b3_fp16.onnx"]})
    assert other_size.status_code == 409 and other_size.json()["detail"]["code"] == "download-not-in-plan"
    # The Default plan is empty: its files are on this system, so a ticked one is skipped and nothing downloads.
    present = client.post("/onnx/model_files/download",
                          json={"rtmpose_pipeline": "default", "files": [f"{RTMW}:rtmw-wholebody133-l-256_b3_fp16.onnx"]})
    assert present.status_code == 202, present.text
    _until_ended(manager)
    assert manager.run.state == "done" and manager.run.downloaded == () and downloads.files == []


def test_a_start_with_no_ticked_file_and_a_second_start_are_refused(downloads, monkeypatch):
    client, manager = _route_client(monkeypatch)
    empty = client.post("/onnx/model_files/download", json={"rtmpose_pipeline": "high_res", "files": []})
    assert empty.status_code == 422 and empty.json()["detail"]["code"] == "download-no-files"
    body = {"rtmpose_pipeline": "high_res", "files": [f"{RTMW}:{FP16}"]}
    assert client.post("/onnx/model_files/download", json=body).status_code == 202
    second = client.post("/onnx/model_files/download", json=body)
    assert second.status_code == 409 and second.json()["detail"]["code"] == "download-running"
    downloads.release.set()
    _until_ended(manager)


def test_cancel_shows_cancelling_then_cancelled(downloads, monkeypatch):
    client, manager = _route_client(monkeypatch)
    assert client.delete("/onnx/model_files/download").json() == {"run": None}
    client.post("/onnx/model_files/download", json={"rtmpose_pipeline": "high_res", "files": [f"{RTMW}:{FP16}"]})
    assert client.delete("/onnx/model_files/download").json()["run"]["state"] == "cancelling"
    _until_ended(manager)
    assert manager.run.state == "cancelled" and manager.run.error is None and manager.run.downloaded == ()


def test_a_download_error_ends_failed_with_skellytrackers_text(downloads, monkeypatch):
    client, manager = _route_client(monkeypatch)
    downloads.error = ArtifactDownloadError("the download of x.onnx failed (offline): no connection to huggingface.co", "offline")
    downloads.release.set()
    client.post("/onnx/model_files/download", json={"rtmpose_pipeline": "high_res", "files": [f"{RTMW}:{FP16}"]})
    _until_ended(manager)
    assert manager.run.state == "failed"
    assert manager.run.error == "the download of x.onnx failed (offline): no connection to huggingface.co"
    assert manager.run.error_code == "offline"


def test_the_job_rides_app_state_and_stays_after_it_ends(downloads):
    manager = ModelDownloadManager()
    assert "model_download" not in cbor2.loads(encode_message(AppStateMessage.from_state_dict(
        server_pid=7, state={"model_download": manager.run})))["state"]
    downloads.release.set()
    manager.start("high_res", [f"{RTMW}:{FP16}"])
    _until_ended(manager)
    message = cbor2.loads(encode_message(AppStateMessage.from_state_dict(server_pid=7, state={"model_download": manager.run})))
    assert message["state"]["model_download"] == {"rtmpose_pipeline": "high_res", "state": "done", "bytes_done": 100,
                                                  "total_bytes": 100, "downloaded": [f"{RTMW}:{FP16}"]}


def test_the_file_names_of_each_pipeline_are_each_precision_of_its_sizes():
    """skellytracker's real catalog: the names that the consent rule accepts."""
    for choice, size in (("default", "l-256"), ("high_res", "l-384")):
        names = model_download.pipeline_file_names(choice)
        assert {f"{RTMW}:rtmw-wholebody133-{size}_b3_fp16.onnx", f"{RTMW}:rtmw-wholebody133-{size}_b3_fp32.onnx",
                "yolox-person@openmmlab-exporter:yolox-person-m_b3_fp32.onnx"} <= names
        assert not any("-m_b3" in name for name in names if name.startswith(RTMW))


# - skellytracker's real download_models, with a stand-in opener -

class Opener:
    """A urllib-style opener that serves `data`; `open` waits for `go` first."""

    def __init__(self, data: bytes):
        self.data, self.go = data, threading.Event()
        self.go.set()

    def open(self, request, timeout=None):
        assert self.go.wait(10)
        response = io.BytesIO(self.data)
        response.status, response.headers = 200, {"Content-Length": str(len(self.data))}
        return response


def _real_download(monkeypatch, tmp_path, opener):
    from skellytracker.core.detectors import download_models
    from skellytracker.core.model_spec import artifacts
    monkeypatch.setenv("SKELLYTRACKER_MODEL_CACHE", str(tmp_path))
    sha = hashlib.sha256(opener.data).hexdigest()
    target = artifacts.download_root() / "rtmw" / "1.1.0" / FP16
    monkeypatch.setattr(model_download, "read_plan", lambda choice: _plan(_item(FP16, "fp16", len(opener.data), target, sha)))
    monkeypatch.setattr(model_download, "_download",
                        lambda plan, progress, cancel: download_models(plan, progress=progress, cancel=cancel, opener=opener))
    return target


def test_skellytrackers_download_models_writes_the_file_and_reports_its_bytes(monkeypatch, tmp_path):
    opener = Opener(b"x" * 200_000)
    target = _real_download(monkeypatch, tmp_path, opener)
    manager = ModelDownloadManager()
    manager.start("high_res", [file_name(RTMW, FP16)])
    _until_ended(manager)
    assert manager.run.state == "done" and manager.run.bytes_done == 200_000 and target.read_bytes() == opener.data


def test_another_error_ends_failed_with_no_code(downloads):
    downloads.error = OSError("the folder cannot be written")
    downloads.release.set()
    manager = ModelDownloadManager()
    manager.start("high_res", [f"{RTMW}:{FP16}"])
    _until_ended(manager)
    assert (manager.run.state, manager.run.error, manager.run.error_code) == ("failed", "the folder cannot be written", None)


def test_skellytrackers_cancel_ends_the_job_cancelled(monkeypatch, tmp_path):
    opener = Opener(b"y" * 200_000)
    opener.go.clear()
    target = _real_download(monkeypatch, tmp_path, opener)
    manager = ModelDownloadManager()
    manager.start("high_res", [file_name(RTMW, FP16)])
    manager.cancel()
    opener.go.set()
    _until_ended(manager)
    assert manager.run.state == "cancelled" and not target.exists()
