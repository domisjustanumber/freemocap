"""
Telemetry integration for FreeMoCap.

Initializes the skellypings TelemetryClient on startup and sends an `app_opened` event with
anonymous system specifications. Respects the user's opt-in/opt-out choice stored in
telemetry_config.json (written by the Electron UI's Settings/Welcome toggle).

The telemetry secret is injected at CI build time via build_info.py. During local development
the default placeholder sends events as unverified (the server accepts them but stores them
separately).
"""

import logging
import os
import sys
from pathlib import Path

import freemocap
from freemocap.build_info import SKELLYPINGS_SECRET, SKELLYPINGS_SERVER_URL
from freemocap.system.default_paths import get_default_freemocap_base_folder_path
from freemocap.system.telemetry.telemetry_config import read_telemetry_enabled
from skellypings import TelemetryClient

logger = logging.getLogger(__name__)

_client: TelemetryClient | None = None
_cameras_sent: bool = False

# Set to "0" to turn pings off without the UI (for example, on a server that runs without Electron).
TELEMETRY_ENV_VAR: str = "FREEMOCAP_TELEMETRY"
# Electron sets this variable when it starts the server. See freemocap-ui/electron/main/services/install-kind.ts.
INSTALL_KIND_ENV_VAR: str = "FREEMOCAP_INSTALL_KIND"
# The release workflow puts this file next to the server executable in each server zip.
INSTALL_KIND_MARKER_FILENAME: str = "freemocap_install_kind.txt"
INSTALL_KINDS: frozenset[str] = frozenset({
    "windows-exe", "windows-zip", "macos", "linux-appimage", "linux-deb", "linux-snap", "linux-flatpak",
    "server-zip", "server-only", "source", "unknown",
})


def _get_user_id_file() -> Path:
    return Path(get_default_freemocap_base_folder_path()) / "telemetry_uid"


def telemetry_disabled_by_env() -> bool:
    """True when the environment variable turns pings off."""
    return os.environ.get(TELEMETRY_ENV_VAR, "").strip().lower() in {"0", "false", "no", "off"}


def resolve_install_kind() -> str:
    """How this copy of FreeMoCap was installed: the Electron value, else the server zip marker, else the frozen or
    source state of the server."""
    from_electron = os.environ.get(INSTALL_KIND_ENV_VAR, "").strip()
    if from_electron:
        return from_electron if from_electron in INSTALL_KINDS else "unknown"
    if not getattr(sys, "frozen", False):
        return "source"
    marker = Path(sys.executable).resolve().parent / INSTALL_KIND_MARKER_FILENAME
    try:
        value = marker.read_text(encoding="utf-8").strip()
    except OSError:
        return "server-only"
    return value if value in INSTALL_KINDS else "unknown"


def _round_gb(value: int | None) -> float | None:
    return None if value is None else round(value / (1024 ** 3), 1)


def _gpu_specs(gpus) -> list[dict[str, object]]:
    """Each GPU's vendor, model, memory and built-in state. No ids, bus addresses or driver versions."""
    return [{
        "vendor": gpu.vendor,
        "name": gpu.name,
        "vram_total_gb": _round_gb(gpu.vram_total_bytes),
        "is_integrated": gpu.is_integrated,
    } for gpu in gpus if not gpu.is_software]


def _collect_system_specs() -> dict[str, object]:
    """Collect anonymous system specifications from skellytracker's host and environment facts."""
    from skellytracker.core.system import probe_environment, probe_host
    host = probe_host()
    return {
        "install_kind": resolve_install_kind(),
        "cpu_name": host.cpu_name,
        "gpus": _gpu_specs(host.gpus),
        "os": host.os_name,
        "os_version": host.os_version,
        "os_release": host.os_release,
        "architecture": host.arch,
        "python_version": probe_environment().python.version,
        "cpu_count_physical": host.cpu_physical_cores,
        "cpu_count_logical": host.cpu_logical_cores,
        "ram_total_gb": round(host.memory_total_bytes / (1024 ** 3), 1),
    }


def initialize_telemetry() -> None:
    """Start the skellypings telemetry client and send an app_opened event, if enabled."""
    global _client

    if telemetry_disabled_by_env():
        logger.info("Skellypings telemetry is off because %s=0", TELEMETRY_ENV_VAR)
        return
    if not read_telemetry_enabled():
        logger.info("Skellypings telemetry is disabled by user preference")
        return

    logger.info(
        "FreeMoCap sends anonymous usage pings. To turn them off, set %s=0 or use the setting in the app. "
        "See https://docs.freemocap.org/about/privacy",
        TELEMETRY_ENV_VAR,
    )

    secret_status: str = "CONFIGURED" if SKELLYPINGS_SECRET != "not-configured" else "NOT CONFIGURED (events will be unverified)"
    logger.info(
        "Skellypings telemetry initializing: server_url=%s, secret=%s, app_version=%s",
        SKELLYPINGS_SERVER_URL,
        secret_status,
        freemocap.__version__,
    )

    user_id_file: Path = _get_user_id_file()
    logger.info("Skellypings user_id_file: %s", user_id_file)

    _client = TelemetryClient(
        server_url=SKELLYPINGS_SERVER_URL,
        secret=SKELLYPINGS_SECRET,
        app_name="freemocap",
        app_version=freemocap.__version__,
        user_id_file=user_id_file,
    )

    specs: dict[str, object] = _collect_system_specs()
    logger.info("Skellypings sending 'app_opened' event with payload: %s", specs)
    _client.track("app_opened", payload=specs)
    logger.info(
        "Skellypings telemetry initialized (user_id=%s, flush_interval=%.1fs)",
        _client.user_id,
        _client._flush_interval,
    )


def shutdown_telemetry() -> None:
    """Flush remaining skellypings events and stop the telemetry client."""
    global _client
    if _client is not None:
        logger.info("Skellypings telemetry shutting down, flushing remaining events...")
        _client.shutdown()
        _client = None
        logger.info("Skellypings telemetry shut down")


def track_event(event_type: str, payload: dict[str, object] | None = None) -> None:
    """Track a skellypings telemetry event. No-op if telemetry is disabled."""
    if _client is not None:
        logger.info("Skellypings tracking event: type=%s, payload=%s", event_type, payload)
        _client.track(event_type=event_type, payload=payload)


def _camera_specs(camera) -> dict[str, object]:
    """One camera's model facts. A camera with no USB ids gets no name, because a name such as a phone's can hold
    its owner's name. Never the path, serial or camera id."""
    vendor_id = getattr(camera, "vendor_id", None)
    product_id = getattr(camera, "product_id", None)
    spec: dict[str, object] = {
        "backend": getattr(camera, "backend", None) or getattr(camera, "backend_name", None),
        "virtual": bool(getattr(camera, "virtual", False)),
    }
    if vendor_id is not None and product_id is not None:
        spec.update({
            "vendor_id": f"{int(vendor_id):04x}",
            "product_id": f"{int(product_id):04x}",
            "name": getattr(camera, "name", None),
            "usb_link": getattr(camera, "usb_link", None),
        })
    return spec


def cameras_ping_pending() -> bool:
    """True while telemetry runs and this launch has not sent its `cameras_detected` event."""
    return _client is not None and not _cameras_sent


def track_cameras_detected(cameras) -> None:
    """Send one `cameras_detected` event per launch, after the first detection that finds a camera."""
    global _cameras_sent
    if _client is None or _cameras_sent:
        return
    cameras = list(cameras)
    if not cameras:
        return
    _cameras_sent = True
    track_event("cameras_detected", payload={"cameras": [_camera_specs(camera) for camera in cameras]})
