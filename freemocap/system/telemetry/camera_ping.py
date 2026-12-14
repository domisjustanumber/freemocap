"""Send the `cameras_detected` ping after the first camera detection of a launch that finds a camera.

skellycam's routes keep the detection result on its camera group manager. This middleware reads it after a detect or
a camera group apply returns without an error. It reads only, and changes no camera state.
"""

import logging

from fastapi import FastAPI, Request, Response

from freemocap.system.telemetry import telemetry

logger = logging.getLogger(__name__)

_DETECTION_PATHS: tuple[str, ...] = ("/camera/detect", "/camera/group/apply")


def add_camera_ping_middleware(app: FastAPI) -> None:
    @app.middleware("http")
    async def camera_ping(request: Request, call_next) -> Response:
        response: Response = await call_next(request)
        if (telemetry.cameras_ping_pending() and request.method == "POST" and response.status_code < 400
                and request.url.path.rstrip("/").endswith(_DETECTION_PATHS)):
            try:
                from freemocap.app.freemocap_application import get_freemocap_app
                cameras = get_freemocap_app().camera_group_manager.detected_cameras.values()
                telemetry.track_cameras_detected(cameras)
            except Exception as error:  # A ping never fails a request.
                logger.debug("Skellypings could not read the detected cameras: %s", error)
        return response
