"""The ping contents of freemocap's telemetry (ADR-4NB7).

- The install kind is the Electron value when it is in the list, else `unknown`. With no Electron value, it is
  `server-zip` when `freemocap_install_kind.txt` is next to the frozen executable, `server-only` when the server is
  frozen with no such file, and `source` when it is not frozen.
- `FREEMOCAP_TELEMETRY=0` turns the pings off.
- Each GPU sends its vendor, name, memory in GB and built-in state, and no id or driver version. A software adapter
  is not sent.
- `cameras_detected` goes once in each launch, after a detection that finds a camera, and only while the pings
  are on. A USB camera sends its USB ids, name, link, backend and virtual state; a camera with no USB ids sends its
  backend and virtual state only. No path, serial or camera id is sent.
"""

import sys
from types import SimpleNamespace

import pytest

from freemocap.system.telemetry import telemetry


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    monkeypatch.delenv(telemetry.INSTALL_KIND_ENV_VAR, raising=False)
    monkeypatch.delenv(telemetry.TELEMETRY_ENV_VAR, raising=False)
    monkeypatch.setattr(telemetry, "_client", None)
    monkeypatch.setattr(telemetry, "_cameras_sent", False)


def test_install_kind_comes_from_electron_first(monkeypatch):
    monkeypatch.setenv(telemetry.INSTALL_KIND_ENV_VAR, "linux-flatpak")
    assert telemetry.resolve_install_kind() == "linux-flatpak"
    monkeypatch.setenv(telemetry.INSTALL_KIND_ENV_VAR, "something-else")
    assert telemetry.resolve_install_kind() == "unknown"


def test_install_kind_without_electron(monkeypatch, tmp_path):
    monkeypatch.delattr(sys, "frozen", raising=False)
    assert telemetry.resolve_install_kind() == "source"

    executable = tmp_path / "freemocap_server"
    executable.write_text("")
    monkeypatch.setattr(sys, "frozen", True, raising=False)
    monkeypatch.setattr(sys, "executable", str(executable))
    assert telemetry.resolve_install_kind() == "server-only"

    (tmp_path / telemetry.INSTALL_KIND_MARKER_FILENAME).write_text("server-zip\n")
    assert telemetry.resolve_install_kind() == "server-zip"


@pytest.mark.parametrize("value, off", [("0", True), ("false", True), ("1", False), ("", False)])
def test_environment_opt_out(monkeypatch, value, off):
    monkeypatch.setenv(telemetry.TELEMETRY_ENV_VAR, value)
    assert telemetry.telemetry_disabled_by_env() is off


def test_gpu_specs_leave_out_ids_and_software_adapters():
    gpu = SimpleNamespace(vendor="nvidia", name="NVIDIA GeForce RTX 4070", vram_total_bytes=12 * 1024 ** 3,
                          is_integrated=False, is_software=False, pci_bus_id="0000:01:00.0", driver_version="555.1")
    software = SimpleNamespace(vendor="other", name="Microsoft Basic Render Driver", vram_total_bytes=None,
                               is_integrated=None, is_software=True)
    assert telemetry._gpu_specs((gpu, software)) == [
        {"vendor": "nvidia", "name": "NVIDIA GeForce RTX 4070", "vram_total_gb": 12.0, "is_integrated": False}]


class _Client:
    def __init__(self):
        self.events = []

    def track(self, event_type, payload=None):
        self.events.append((event_type, payload))


def test_cameras_detected_is_sent_once_and_keeps_out_private_fields(monkeypatch):
    client = _Client()
    monkeypatch.setattr(telemetry, "_client", client)
    usb = SimpleNamespace(name="Arducam OV9281", vendor_id=0x0C45, product_id=0x6366, usb_link="USB 2",
                          backend="v4l2", virtual=False, path="/dev/video0", has_serial=True)
    phone = SimpleNamespace(name="Alex's iPhone Camera", vendor_id=None, product_id=None, usb_link="unknown",
                            backend="avfoundation", virtual=False, path="phone")

    telemetry.track_cameras_detected([])
    assert client.events == [] and telemetry.cameras_ping_pending()

    telemetry.track_cameras_detected([usb, phone])
    telemetry.track_cameras_detected([usb])
    assert client.events == [("cameras_detected", {"cameras": [
        {"backend": "v4l2", "virtual": False, "vendor_id": "0c45", "product_id": "6366", "name": "Arducam OV9281",
         "usb_link": "USB 2"},
        {"backend": "avfoundation", "virtual": False},
    ]})]
    assert not telemetry.cameras_ping_pending()


def test_no_camera_event_while_telemetry_is_off():
    telemetry.track_cameras_detected([SimpleNamespace(vendor_id=1, product_id=2, name="x", backend=None)])
    assert telemetry._cameras_sent is False
