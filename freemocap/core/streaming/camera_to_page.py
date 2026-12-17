"""The camera-to-page time of each frame connection: camera arrival to the page's acknowledgment, on one clock."""
import time
from collections import deque

from skellycam.core.capture_timings import CAPACITY, stats

CAMERA_TO_PAGE_IN_FLIGHT = 8  # frames sent and not acknowledged; a page that never answers keeps no more
CAMERA_TO_PAGE_WINDOW_NS = 1_000_000_000  # the window of a summary, as skellycam's capture summaries


class CameraToPage:
    """The time from the camera arrival of each frame to the page's acknowledgment of it, for one connection.

    Both ends are `time.perf_counter_ns` of this machine: `FrameContext.timestamp` is the mean SkellyCam arrival time
    of the frame's cameras, and the acknowledgment time is read when it arrives. The page acknowledges only its newest
    frame, so a frame that it skipped gives no sample. The event loop of the connection writes and reads it.
    """

    def __init__(self, clock=time.perf_counter_ns) -> None:
        self._clock = clock
        self._in_flight: dict[int, int] = {}
        self._samples: deque[tuple[int, int]] = deque(maxlen=CAPACITY)

    def sent(self, frame_number: int, arrival_ns: float) -> None:
        if arrival_ns <= 0:
            return
        self._in_flight[frame_number] = int(arrival_ns)
        if len(self._in_flight) > CAMERA_TO_PAGE_IN_FLIGHT:
            del self._in_flight[next(iter(self._in_flight))]

    def acknowledged(self, frame_number: int) -> None:
        arrival_ns = self._in_flight.pop(frame_number, None)
        for skipped in [number for number in self._in_flight if number < frame_number]:
            del self._in_flight[skipped]
        if arrival_ns is not None:
            now = self._clock()
            self._samples.append((now, now - arrival_ns))

    def summary(self) -> dict | None:
        """`n`, p50, p95 and max in ms of the last second (skellycam `stats`), or None with no sample in it."""
        start = self._clock() - CAMERA_TO_PAGE_WINDOW_NS
        recent = [duration for at, duration in self._samples if at >= start]
        return stats(len(recent), recent) if recent else None
