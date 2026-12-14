"""The download prompt of the first start (ADR-4RXT): when it is due, the record of the answer and its key, the start of
the ticked downloads, the routes, the offer of the pack, and the quick check after an install. Stand-ins replace
skellytracker; nothing here downloads or installs."""
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from freemocap.core.streaming.message_model import CertificationSnapshot, EpPackResult
from freemocap.system.certify import download_prompt
from freemocap.system.certify.download_prompt import DownloadPromptManager, EpOffer, check_after_install
from freemocap.system.certify.quick_check import StartRefused

OFFER = EpOffer("gpu-ep", "CUDA", 900, 2000, ("pypi.org",), (("NVIDIA", "https://example.org/licence"),))


@pytest.fixture
def record(monkeypatch, tmp_path):
    path = tmp_path / "certify" / "download-prompt.json"
    monkeypatch.setattr(download_prompt, "record_path", lambda: path)
    return path


def _manager(key=None, offer=OFFER, files=("rtmw:model.onnx",)) -> DownloadPromptManager:
    key = key if key is not None else {"freemocap": "2.0.0", "gpus": ["4318:1:RTX"]}
    return DownloadPromptManager(read_key=lambda: key, read_offer=lambda: offer,
                                 read_models=lambda: SimpleNamespace(items=files))


def _answer(manager, pack=None, files=(), refuse=None):
    started = []

    def start(what):
        def run(value):
            if refuse == what:
                raise StartRefused(409, {"code": "pipelines-running", "message": "Work runs."})
            started.append((what, value))
        return run
    result = manager.answer(execution_provider=pack, model_files=list(files), start_pack=start("pack"),
                            start_models=start("models"))
    return result, started


def test_the_prompt_is_due_with_an_item_and_no_answer_and_is_read_one_time(record):
    calls = []
    manager = _manager()
    manager.read_offer = lambda: calls.append(1) or OFFER
    manager.refresh()
    manager.refresh()
    assert manager.due and calls == [1]
    assert manager.add_to(CertificationSnapshot()).download_prompt is True
    assert manager.add_to(None) is None


def test_with_no_item_there_is_no_prompt_and_no_record(record):
    manager = _manager(offer=None, files=())
    manager.refresh()
    assert not manager.due and not record.exists()


def test_a_decline_is_recorded_and_the_prompt_comes_back_only_for_a_new_key(record):
    manager = _manager()
    manager.refresh()
    result, started = _answer(manager)
    assert result == {"answer": "declined", "pack": None, "models": None} and started == []
    assert not manager.due
    again = _manager()
    again.refresh()
    assert not again.due  # the same release and the same GPUs
    new_gpu = _manager(key={"freemocap": "2.0.0", "gpus": ["4318:2:RTX 2"]})
    new_gpu.refresh()
    new_release = _manager(key={"freemocap": "2.1.0", "gpus": ["4318:1:RTX"]})
    new_release.refresh()
    assert new_gpu.due and new_release.due


def test_an_accept_starts_each_ticked_download_and_records_the_answer(record):
    manager = _manager()
    manager.refresh()
    result, started = _answer(manager, pack="gpu-ep", files=["rtmw:model.onnx"])
    assert result["answer"] == "accepted" and result["pack"]["code"] == result["models"]["code"] == "started"
    assert started == [("pack", "gpu-ep"), ("models", ["rtmw:model.onnx"])]
    assert '"accepted"' in record.read_text(encoding="utf-8") and not manager.due


def test_a_refused_start_gives_its_reason_and_a_pack_that_is_not_offered_does_not_start(record):
    manager = _manager()
    result, started = _answer(manager, pack="gpu-ep", files=["rtmw:model.onnx"], refuse="pack")
    assert result["pack"] == {"code": "pipelines-running", "message": "Work runs."} and started == [("models", ["rtmw:model.onnx"])]
    result, started = _answer(manager, pack="other-ep")
    assert result["pack"]["code"] == "not-offered" and started == []


def test_a_broken_read_leaves_no_prompt(record):
    manager = _manager()
    manager.read_offer = lambda: (_ for _ in ()).throw(RuntimeError("broken store"))
    manager.refresh()
    assert not manager.due


def _row(key, state, source="pypi", place=None):
    return SimpleNamespace(key=key, label=key.upper(), state=state, source=source, place=place, download_bytes=10,
                           disk_bytes=20, licences=(("Licence", "https://example.org/l"),))


def test_the_offer_is_the_first_add_pack_offer_that_the_app_can_install(monkeypatch):
    from skellytracker.core import eps
    rows = [_row("other-ep", "ready", place="store"), _row("gpu-ep", "not_installed")]
    monkeypatch.setattr("freemocap.core.tracking.execution_providers.execution_provider_rows", lambda: rows)
    offers = (SimpleNamespace(kind="update-driver", ep_key=None), SimpleNamespace(kind="add-pack", ep_key="other-ep"),
              SimpleNamespace(kind="add-pack", ep_key="gpu-ep"))
    monkeypatch.setattr(eps, "recommend", lambda form: SimpleNamespace(offers=offers))
    wheel = SimpleNamespace(url="https://pypi.org/files/a.whl")
    monkeypatch.setattr(eps, "plan_install", lambda keys: SimpleNamespace(packs=(SimpleNamespace(wheels=(wheel, wheel)),)))
    assert download_prompt.ep_offer() == EpOffer("gpu-ep", "GPU-EP", 10, 20, ("pypi.org",),
                                                 (("Licence", "https://example.org/l"),))
    rows[1] = _row("gpu-ep", "ready", place="store")
    assert download_prompt.ep_offer() is None


def _recommendation(*skipped):
    return lambda: SimpleNamespace(skipped=skipped)


def _candidate(key, needs_check=True, device="gpu:0"):
    return SimpleNamespace(ep_key=key, needs_check=needs_check, device_key=device)


@pytest.fixture
def plan(monkeypatch):
    import skellytracker
    details = {}
    monkeypatch.setattr(skellytracker, "certify_plan", lambda level, **options: {"seconds_estimate": 40, "details": details})
    return details


def test_after_an_install_the_quick_check_runs_only_for_a_pair_with_no_valid_pass(plan):
    started = []
    start = lambda key, device, seconds: started.append((key, device, seconds))  # noqa: E731
    assert check_after_install("gpu-ep", lambda: False, start, _recommendation(_candidate("gpu-ep"))) == "started"
    assert started == [("gpu-ep", "gpu:0", 40)]
    assert check_after_install("gpu-ep", lambda: False, start, _recommendation(_candidate("gpu-ep", False))) == "no-check-needed"
    assert check_after_install("gpu-ep", lambda: False, start, _recommendation(_candidate("other-ep"))) == "no-check-needed"
    assert check_after_install("gpu-ep", lambda: True, start, _recommendation(_candidate("gpu-ep"))) == "start-check-required"
    plan["not_run"] = {"live": "no-camera"}
    assert check_after_install("gpu-ep", lambda: False, start, _recommendation(_candidate("gpu-ep"))) == "cannot-run"
    assert len(started) == 1


def test_a_refused_quick_check_after_an_install_is_left_to_the_ep_setting(plan):
    def refuse(*_):
        raise StartRefused(409, {"code": "pipelines-running", "message": "Work runs."})
    assert check_after_install("gpu-ep", lambda: False, refuse, _recommendation(_candidate("gpu-ep"))) == "refused"


def test_the_pack_manager_calls_the_step_after_a_done_install_only():
    from freemocap.tests.test_ep_packs import _checks
    from freemocap.system.certify.ep_packs import EpPackManager
    after = []
    manager = EpPackManager(quick_checks=_checks(), after_install=after.append)
    for result in (EpPackResult("install", "gpu-ep", "done"), EpPackResult("install", "gpu-ep", "failed"),
                   EpPackResult("remove", "gpu-ep", "done")):
        manager.run, manager._ended = SimpleNamespace(), result
        manager.refresh()
    assert after == ["gpu-ep"]
    manager.after_install = lambda key: (_ for _ in ()).throw(RuntimeError("broken"))
    manager.run, manager._ended = SimpleNamespace(), EpPackResult("install", "gpu-ep", "done")
    manager.refresh()  # a broken step does not break the reap
    assert manager.last_result.result == "done" and manager.run is None


def test_routes_read_the_prompt_and_answer_it(monkeypatch, record):
    from freemocap.api.http.certify import download_prompt_router as module
    from freemocap.api.http.onnx import model_files_router
    plan_of = SimpleNamespace(items=(), licenses=(), total_bytes=0, hosts=(), no_address=())
    monkeypatch.setattr("freemocap.core.tracking.model_download.read_plan", lambda pipeline: plan_of)
    manager = _manager()
    manager.refresh()
    started = []
    application = SimpleNamespace(download_prompt=manager, pipeline_holds=lambda: (),
                                  ep_packs=SimpleNamespace(start=lambda action, key, holds: started.append((action, key))),
                                  model_downloads=SimpleNamespace(start=lambda pipeline, files: started.append((pipeline, files))))
    monkeypatch.setattr("freemocap.app.freemocap_application.get_freemocap_app", lambda: application)
    app = FastAPI()
    app.include_router(module.download_prompt_router)
    client = TestClient(app)
    body = client.get("/certify/download_prompt").json()
    assert body["due"] is True and body["pack"]["execution_provider"] == "gpu-ep"
    assert body["pack"]["licences"] == [{"name": "NVIDIA", "url": "https://example.org/licence"}]
    assert body["models"]["rtmpose_pipeline"] == "default" and body["models"]["complete"] is True
    answer = client.post("/certify/download_prompt", json={"execution_provider": "gpu-ep", "model_files": ["a:b.onnx"]}).json()
    assert answer["answer"] == "accepted" and answer["pack"]["code"] == "started"
    assert started == [("install", "gpu-ep"), ("default", ["a:b.onnx"])]
    assert client.get("/certify/download_prompt").json()["due"] is False
    assert model_files_router  # the plan of the models is the Pipeline row's (ADR-4YW3)
