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


def _plans(level: str, blender_exe_path: str | None = None, **_) -> tuple:
    from freemocap.system.certify.checks import plans
    return plans(level, blender_exe_path)


def _app():
    from freemocap.app.freemocap_application import get_freemocap_app
    return get_freemocap_app()


def _hung_cameras() -> list:
    return list(_app().camera_group_manager.hung_camera_ids)


def _wedged_cameras() -> dict:
    """`{camera_id: (name, code)}`: each camera of a closed group (`closed_failures`) or of an open group
    (`to_state_dict()`, state failed or dead) with a failure code of `WEDGE_CODES`. Read only."""
    # shortcut: reads to_state_dict() and closed_failures only, so a failed then unselected camera gives
    # pipelines-running while its group is listed; use wedged_camera_ids() when skellycam has it.
    from skellycam.core.camera.capture.failure_codes import WEDGE_CODES
    app = _app()
    manager = app.camera_group_manager
    failures = {camera_id: failure for camera_id, (_, failure) in list(manager.closed_failures.items())}
    names = dict(app.camera_names)
    for group in manager.to_state_dict()["camera_groups"].values():
        names |= {camera_id: config["camera_name"] for camera_id, config in group["configs"].items()}
        failures |= {camera_id: camera["status"]["failure"] for camera_id, camera in group["cameras"].items()
                     if camera["status"]["state"] in ("failed", "dead")}
    return {str(camera_id): (names.get(camera_id, ""), failure["code"]) for camera_id, failure in failures.items()
            if (failure or {}).get("code") in WEDGE_CODES}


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
        wedged_cameras=_wedged_cameras,
        log_queue=_log_queue,
        # Decision 12: the reviewed rows "this platform is certified for freemocap", each from a `full` report reviewed
        # on an issue: {"platform": "<host.os.key>", "kind": "full", "issue", "reviewed"}. None is reviewed yet.
        reviewed_rows=(),
        platform_key=_platform_key, on_crash=_on_crash)
