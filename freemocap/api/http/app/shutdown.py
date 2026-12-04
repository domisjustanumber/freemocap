"""
Clean shutdown endpoint with proper async handling.
"""
import asyncio
import logging

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse
from skellycam.core.camera.camera_manager import CamerasNotClosed
from skellycam.core.camera_group.camera_group_manager import close_camera_groups_before_exit

logger = logging.getLogger(__name__)

shutdown_router = APIRouter(tags=["App"])


async def close_cameras_before_exit(app: FastAPI) -> None:
    """Close the camera groups. A camera that did not close (skellycam specs/host-api.md 6) is a fatal error of the
    app, so the server exits with an error status; the first fatal error stays."""
    not_closed = await close_camera_groups_before_exit()
    if not_closed:
        error = CamerasNotClosed(not_closed)
        logger.error(f"Cameras did not close before the exit: {error}")
        if app.state.fatal_error is None:
            app.state.fatal_error = error


@shutdown_router.post(
    "/shutdown",
    summary="Gracefully shutdown the server",
    response_model=dict[str, str | float]
)
async def shutdown_server(
        request: Request,
) -> JSONResponse:
    """
    Initiate graceful server shutdown.

    This endpoint triggers a graceful shutdown of the entire FreeMoCap system,
    including all camera groups and the server itself.

    Returns:
        JSON response confirming shutdown initiation; with `camera_close_seconds` while skellycam's part of a check
        runs, the longest time the exit can take to close its cameras (a kill loses their restore)
    """
    logger.info(f"Shutdown requested via API - {request.url}")
    from skellytracker import note_exit_requested
    # First act: an ordered close is then no unclean exit of a GPU EP, even if the process is killed later.
    await asyncio.to_thread(note_exit_requested)

    # The server supervisor observes this flag and runs graceful shutdown.
    await close_cameras_before_exit(request.app)
    from freemocap.app.freemocap_application import get_freemocap_app
    try:
        camera_close_seconds = get_freemocap_app().quick_checks.camera_close_seconds
    except RuntimeError:  # no application, so no check (the router served on its own, as in tests)
        camera_close_seconds = None
    request.app.state.global_kill_flag.value = True
    logger.info("Requested server shutdown")
    return JSONResponse(
        content={
            "status": "shutdown_initiated",
            "message": "Server shutting down. Goodbye! 👋",
            **({} if camera_close_seconds is None else {"camera_close_seconds": camera_close_seconds}),
        },
        status_code=200
    )
