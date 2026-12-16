"""freemocap's values for the shared certify folder `freemocap/certify_app` (`CertifyApp`, `certify_app.app.current`).

The folder reads them in each process of the app, also in the spawn child of a check, so this module imports the heavy
parts (skellytracker, the application) only inside the functions that need them.
"""
import importlib.metadata
from functools import cache
from pathlib import Path

import freemocap
from freemocap.certify_app.app import CertifyApp


@cache
def _versions() -> dict:
    def version(name: str) -> str | None:
        try:
            return importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            return None
    return {"freemocap": freemocap.__version__, "skellycam": version("skellycam"), "skellytracker": version("skellytracker")}


@cache  # read every few seconds by the status refresh; it does not change while the backend runs
def _platform_key() -> str | None:
    """This system's platform: `host.os.key` of report format 3.10 from skellycam's shared function (ADR-QF5F), or None
    when a part is not known. The one call site of the key."""
    import skellycam
    return skellycam.platform_key()


def _data_folder():
    from freemocap.system.default_paths import get_default_freemocap_base_folder_path
    return get_default_freemocap_base_folder_path()


def _app_block() -> dict:
    from freemocap.system.certify.build_identity import app_block
    return app_block()


def _host_block() -> dict:
    from freemocap.certification import _host
    return _host()


def _own_identity(full: bool) -> tuple:
    from freemocap.certification import _identity
    return _identity(full)


def _interrupted_media(checks: list) -> list:
    from freemocap.certification import interrupted_media
    return interrupted_media(checks)


def _stores() -> dict:
    import skellytracker
    return {"skellytracker": skellytracker}


# Git-ignored; a developer or the installer build writes it (ADR-00BA). PyInstaller bundles it next to this module.
RELAY_URL_FILE = Path(__file__).parent / "certify_relay_url.txt"


def _relay_url_from_file() -> str:
    """The relay address in `RELAY_URL_FILE`, or "" (relay off) when the file is missing or empty."""
    try:
        return RELAY_URL_FILE.read_text(encoding="utf-8").strip()
    except FileNotFoundError:
        return ""


def _has_checks() -> bool:
    from freemocap.system.certify.checks import has_checks
    return has_checks()


def _plans(level: str, blender_exe_path: str | None = None, cameras: list[str] | None = None, **_) -> tuple:
    from freemocap.system.certify.checks import plans
    return plans(level, blender_exe_path, cameras)


def _app():
    from freemocap.app.freemocap_application import get_freemocap_app
    return get_freemocap_app()


def _hung_cameras() -> list:
    return list(_app().camera_group_manager.hung_camera_ids)


def _wedged_cameras() -> dict:
    """`{camera_id: (name, code)}` of each camera whose failure blocks (skellycam's `wedged_camera_ids()`). Read only.
    The name is skellycam's, else the last name that an open group showed (`camera_names`), else "": never the id."""
    app = _app()
    found = {}
    for camera_id, camera in app.camera_group_manager.wedged_camera_ids().items():
        name = camera["name"] or app.camera_names.get(camera_id, "")
        found[str(camera_id)] = ("" if name == f"Camera-{camera_id}" else name, camera["code"])  # the default holds the id
    return found


def _unchecked_cameras() -> list:
    """Each unchecked camera model of skellycam's last detection (`unchecked_models()`): it reads no device."""
    return _app().camera_group_manager.unchecked_models()


def _cameras_checked(end: dict) -> None:
    """After a run with a camera part (ADR-E9BT): hold each camera that the run left wedged: the ids that certify
    gave, else the cameras of the wedged labels by skellycam's rule (a); after a run that stopped badly also each
    camera of the checked models (`selected`; None: each camera). Then mark the detected cameras again from the record.
    It runs in the thread of the check's refresh, off the event loop: `camera_ids_for_labels` runs a child on Windows.
    While it runs the check's `run` is still set, so each camera apply and each Detect is refused."""
    manager = _app().camera_group_manager
    held = set(end["wedged_ids"]) if end["wedged_ids"] is not None else (
        manager.camera_ids_for_labels(end["wedged_labels"]) if end["wedged_labels"] else set())
    if end["stopped_badly"] and end["selected"] != []:
        held |= manager.camera_ids_for_labels(end["selected"])
    if held:  # before the mark: a fault of the record must not lose the hold
        manager.hold_hung(held)
    manager.refresh_checked()


def _log_queue():
    from skellylogs import get_websocket_log_queue
    return get_websocket_log_queue()


def _on_crash(record: dict, crashed: str | None) -> None:
    from freemocap.system.certify.checks import on_crash
    on_crash(record, crashed)


def certify_app() -> CertifyApp:
    from freemocap.certification import EXCEPTION_TEXT, REASON_TEXTS
    from freemocap.system.certify.checks import full_check_job, start_check_job
    return CertifyApp(
        name="freemocap", display_name="FreeMoCap", data_folder=_data_folder, app_block=_app_block,
        host_block=_host_block, versions=_versions, own_identity=_own_identity, interrupted_media=_interrupted_media,
        own_reason_texts=REASON_TEXTS, exception_text=EXCEPTION_TEXT, stores=_stores,
        relay_url=_relay_url_from_file(),  # empty means relay off, issue form only
        relay_url_env_var="FREEMOCAP_CERTIFY_RELAY_URL", relay_repository="domisjustanumber/skellycertify",
        has_checks=_has_checks, jobs={"quick": start_check_job, "full": full_check_job}, plans=_plans,
        manager=lambda: _app().quick_checks, holds=lambda: _app().pipeline_holds(), hung_cameras=_hung_cameras,
        wedged_cameras=_wedged_cameras, unchecked_cameras=_unchecked_cameras, cameras_checked=_cameras_checked,
        log_queue=_log_queue,
        # Decision 12: the reviewed rows "this platform is certified for freemocap", each from a `full` report reviewed
        # on an issue: {"platform": "<host.os.key>", "kind": "full", "issue", "reviewed"}. None is reviewed yet.
        reviewed_rows=(),
        platform_key=_platform_key, on_crash=_on_crash)
