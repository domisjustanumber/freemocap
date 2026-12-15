"""freemocap's values for the shared certify folder `freemocap/certify_app` (`CertifyApp`, `certify_app.app.current`).

The folder reads them in each process of the app, also in the spawn child of a check, so this module imports the heavy
parts (skellytracker, the application) only inside the functions that need them.
"""
import importlib.metadata
from functools import cache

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
    """This system's platform: `host.os.key` of report format 3.10, or None when a part is not known. The one call site
    of the key: it becomes skellycam's shared platform function when that exists."""
    from freemocap.certification import _host
    return _host()["os"]["key"]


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
        relay_url="https://skellycertify-relay.dom-dd0.workers.dev",  # R5: empty means relay off, issue form only
        relay_url_env_var="FREEMOCAP_CERTIFY_RELAY_URL", relay_repository="domisjustanumber/skellycertify",
        has_checks=_has_checks, jobs={"quick": start_check_job, "full": full_check_job}, plans=_plans,
        manager=lambda: _app().quick_checks, holds=lambda: _app().pipeline_holds(), hung_cameras=_hung_cameras,
        log_queue=_log_queue,
        # Decision 12: the reviewed rows "this platform is certified for freemocap", each from a `full` report reviewed
        # on an issue: {"platform": "<host.os.key>", "kind": "full", "issue", "reviewed"}. None is reviewed yet.
        reviewed_rows=(),
        platform_key=_platform_key, on_crash=_on_crash)
