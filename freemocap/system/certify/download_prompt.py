"""The download prompt of the first start (ADR-4RXT, skellytracker ADR-S4T7 item 8).

skellytracker never starts a download by itself. The first time FreeMoCap starts on a system, the app shows one prompt
with the EP pack and the model files of the default setup: the first `add-pack` offer of skellytracker's performance
recommendation, and the absent model files of the default RTMPose pipeline. Building the prompt uses no network.

The answer (accepted or declined) is recorded in `<base data folder>/certify/download-prompt.json` with the key of this
system: the freemocap release and the GPU models. The prompt comes back only when that key changes. A system with no
item to offer gets no prompt and no record.

An accepted prompt starts the install of the ticked EP pack (`ep_packs.py`) and the download of the ticked model files
(`model_download.py`). Each keeps its own busy rule and its own progress in `app_state`.
"""
import json
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import freemocap

logger = logging.getLogger(__name__)

PROMPT_PIPELINE = "default"
"""The RTMPose pipeline of the default setup. The high-resolution pipeline downloads from its Pipeline row (ADR-4YW3)."""


def record_path() -> Path:
    from freemocap.system.certify.relay import certify_folder
    return certify_folder() / "download-prompt.json"


def system_key() -> dict:
    """The key of an answer: the freemocap release and the model of each GPU. A new GPU or a new release asks again."""
    from skellytracker.core.system.host import probe_host
    gpus = sorted(f"{gpu.pci_vendor_id}:{gpu.pci_device_id}:{gpu.name}" for gpu in probe_host().gpus)
    return {"freemocap": freemocap.__version__, "gpus": gpus}


def read_answer() -> dict | None:
    try:
        return json.loads(record_path().read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def write_answer(key: dict, answer: str) -> None:
    path = record_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"key": key, "answer": answer,
                                "date_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}, indent=2),
                    encoding="utf-8")


@dataclass(frozen=True)
class EpOffer:
    execution_provider: str
    name: str
    download_bytes: int
    disk_bytes: int
    hosts: tuple[str, ...]
    licences: tuple[tuple[str, str], ...]


def ep_offer() -> EpOffer | None:
    """The EP pack of the default setup: the first `add-pack` offer of the performance recommendation that the app can
    install (a wheel pack that is not installed or is stale), or None. The sizes and the licences come from the status
    row of the EP (they count its component); the hosts from the addresses of its wheels."""
    from urllib.parse import urlparse

    from skellytracker.core import eps
    from freemocap.system.certify.ep_packs import PACK_SOURCES, pack_row
    for offer in eps.recommend("performance").offers:
        if offer.kind != "add-pack" or offer.ep_key is None:
            continue
        row = pack_row(offer.ep_key)
        if row is None or row.source not in PACK_SOURCES or row.state not in ("not_installed", "stale"):
            continue
        wheels = (wheel for pack in eps.plan_install([offer.ep_key]).packs for wheel in pack.wheels)
        hosts = tuple(dict.fromkeys(host for host in (urlparse(wheel.url).hostname for wheel in wheels) if host))
        return EpOffer(offer.ep_key, row.label or offer.ep_key, row.download_bytes, row.disk_bytes, hosts,
                       tuple(tuple(licence) for licence in row.licences))
    return None


def model_plan():
    from freemocap.core.tracking.model_download import read_plan
    return read_plan(PROMPT_PIPELINE)


@dataclass
class DownloadPromptManager:
    """Whether the prompt is due, and the answer. `due` is read once, after each answer and after each restart."""
    read_key: Callable[[], dict] = system_key
    read_offer: Callable[[], EpOffer | None] = ep_offer
    read_models: Callable[[], object] = model_plan
    due: bool = False
    _read: bool = False
    _lock: threading.Lock = field(default_factory=threading.Lock)

    def refresh(self) -> None:
        """Read once whether the prompt is due. A failure leaves no prompt: the Pipeline row and the EP setting still offer
        each download."""
        if self._read:
            return
        try:
            due = self._items_due()
        except Exception:  # noqa: BLE001 - no prompt is safe; each download keeps its own row
            logger.exception("The download prompt could not be read")
            due = False
        with self._lock:
            self.due, self._read = due, True

    def _items_due(self) -> bool:
        answer = read_answer()
        if answer is not None and answer.get("key") == self.read_key():
            return False
        plan = self.read_models()
        return self.read_offer() is not None or bool(plan.items)

    def add_to(self, snapshot):
        from dataclasses import replace
        return None if snapshot is None else replace(snapshot, download_prompt=self.due)

    def answer(self, *, execution_provider: str | None, model_files: list[str],
               start_pack: Callable[[str], object], start_models: Callable[[list[str]], object]) -> dict:
        """Record the answer and start each ticked download. Nothing ticked is a decline. A download that is refused
        (for example while a check runs) gives its reason; the Pipeline row and the EP setting still offer it."""
        accepted = bool(execution_provider or model_files)
        write_answer(self.read_key(), "accepted" if accepted else "declined")
        with self._lock:
            self.due = False
        started: dict = {"answer": "accepted" if accepted else "declined", "pack": None, "models": None}
        if execution_provider:
            offer = self.read_offer()
            if offer is None or offer.execution_provider != execution_provider:
                started["pack"] = {"code": "not-offered", "message": f"{execution_provider} is not the offered pack."}
            else:
                started["pack"] = _started(lambda: start_pack(execution_provider))
        if model_files:
            started["models"] = _started(lambda: start_models(model_files))
        logger.info("Download prompt answered: %s", started)
        return started


def _started(start: Callable[[], object]) -> dict:
    from freemocap.core.tracking.model_download import DownloadRefused
    from freemocap.system.certify.quick_check import StartRefused
    try:
        start()
    except StartRefused as error:
        return {"code": error.detail.get("code"), "message": error.detail.get("message")}
    except DownloadRefused as error:
        return error.detail
    return {"code": "started", "message": None}


def check_after_install(key: str, start_required: Callable[[], bool], start_check: Callable[[str, str, int | None], object],
                        recommend: Callable[[], object] | None = None) -> str:
    """After an install of a pack ends `done`: start the quick check of the EP on its GPU when the pair has no valid pass
    (the performance recommendation skips it with `needs_check`). Not while the start check is required: it checks each
    GPU EP with no pass. A refused start leaves the EP setting's offer of the check (ADR-WKE6). Returns what happened."""
    import skellytracker
    from freemocap.system.certify.quick_check import StartRefused
    if start_required():
        return "start-check-required"
    if recommend is None:
        from skellytracker.core import eps
        recommendation = eps.recommend("performance")
    else:
        recommendation = recommend()
    pair = next((candidate for candidate in recommendation.skipped
                 if candidate.ep_key == key and candidate.needs_check and candidate.device_key), None)
    if pair is None:
        return "no-check-needed"
    try:
        plan = skellytracker.certify_plan("quick", execution_providers=[key], device=pair.device_key)
        if (plan.get("details") or {}).get("not_run"):
            return "cannot-run"
        start_check(key, pair.device_key, plan.get("seconds_estimate"))
    except StartRefused as error:
        logger.info("The quick check after the install of %s was refused: %s", key, error.detail.get("code"))
        return "refused"
    except Exception:  # noqa: BLE001 - the EP setting still offers the check
        logger.exception("The quick check after the install of %s could not start", key)
        return "error"
    logger.info("Quick check of %s on %s started after its install", key, pair.device_key)
    return "started"

