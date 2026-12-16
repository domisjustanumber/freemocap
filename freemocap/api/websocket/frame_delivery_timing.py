"""Bounded, periodic measurements of live frame delivery."""

import logging
import time
from collections import deque
from dataclasses import dataclass, field
from statistics import mean

from skellycam.core.capture_timings import CAPACITY, stats

logger = logging.getLogger(__name__)
SLOW_DELIVERY_SHARE = 0.5


@dataclass(frozen=True, slots=True)
class FrameDeliverySample:
    source_seconds: float
    composition_seconds: float
    encoding_seconds: float
    send_seconds: float
    payload_bytes: int


@dataclass(slots=True)
class FrameDeliveryTiming:
    connection_id: str
    samples: deque[FrameDeliverySample] = field(default_factory=lambda: deque(maxlen=300))
    started_at: float = field(default_factory=time.perf_counter)
    delivered: int = 0

    def record(self, sample: FrameDeliverySample) -> None:
        self.samples.append(sample)
        self.delivered += 1
        now = time.perf_counter()
        elapsed = now - self.started_at
        if elapsed < 5.0:
            return
        work = mean(item.composition_seconds + item.encoding_seconds + item.send_seconds for item in self.samples)
        # Quiet while delivery keeps up: a line only when compose, encode and send take half of the time or more.
        if work * self.delivered / elapsed >= SLOW_DELIVERY_SHARE:
            logger.warning(
                "Slow live frame delivery [%s]: %.1f fps; mean ms: source/wait=%.1f compose=%.1f "
                "encode=%.1f send=%.1f; mean payload=%.1f KiB",
                self.connection_id, self.delivered / elapsed,
                mean(item.source_seconds for item in self.samples) * 1000,
                mean(item.composition_seconds for item in self.samples) * 1000,
                mean(item.encoding_seconds for item in self.samples) * 1000,
                mean(item.send_seconds for item in self.samples) * 1000,
                mean(item.payload_bytes for item in self.samples) / 1024,
            )
        self.samples.clear()
        self.started_at = now
        self.delivered = 0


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
