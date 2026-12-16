"""The server log stays quiet in normal use and loud for a real fault.

- The live frame delivery writes no line while it keeps up. It writes one warning for each 5 s in which the relay
  spends half of the time or more on the compose, encode and send of frames.
- An HTTP request that fails gives its time in seconds from one clock.
- A client that leaves before the answer (Starlette: "No response returned." with the client disconnected) is one
  quiet line, not an ERROR with a traceback. The same error with the client still connected stays an ERROR.
"""
import asyncio
import logging
import re
import time

import pytest
from fastapi import FastAPI

from freemocap.api.middleware.add_middleware import add_middleware
from freemocap.api.websocket.frame_delivery_timing import FrameDeliverySample, FrameDeliveryTiming


def _deliver(seconds_each: float, caplog) -> list[logging.LogRecord]:
    sample = FrameDeliverySample(0.0, seconds_each, seconds_each, seconds_each, 1024)
    timing = FrameDeliveryTiming(connection_id="c")
    timing.samples.extend([sample] * 149)  # 30 fps for 5 s
    timing.delivered = 149
    timing.started_at = time.perf_counter() - 5.0
    caplog.clear()
    with caplog.at_level(logging.DEBUG, logger="freemocap.api.websocket.frame_delivery_timing"):
        timing.record(sample)
    return caplog.records


def test_frame_delivery_writes_a_line_only_when_it_is_slow(caplog):
    assert _deliver(0.001, caplog) == []
    records = _deliver(0.01, caplog)
    assert [record.levelno for record in records] == [logging.WARNING]


def _app(inner) -> FastAPI:
    app = FastAPI()
    add_middleware(app)
    app.mount("/inner", inner)
    return app


def _call(app: FastAPI, receive) -> list[dict]:
    sent: list[dict] = []

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "GET", "scheme": "http",
             "path": "/inner/x", "raw_path": b"/inner/x", "root_path": "", "query_string": b"", "headers": [],
             "client": ("test", 1), "server": ("test", 80)}
    asyncio.run(app(scope, receive, send))
    return sent


async def _no_answer(scope, receive, send):
    """An app that ends with no answer, as one does when the client left."""
    while (await receive())["type"] != "http.disconnect":
        pass


async def _raises(scope, receive, send):
    raise ValueError("a real fault")


def test_a_client_that_leaves_is_one_quiet_line(caplog):
    messages = iter([{"type": "http.request", "body": b"", "more_body": False}])

    async def receive():
        return next(messages, {"type": "http.disconnect"})

    with caplog.at_level(logging.DEBUG):
        _call(_app(_no_answer), receive)
    lines = [record for record in caplog.records
             if record.name == "freemocap.api.middleware.add_middleware" and record.levelno >= logging.INFO]
    assert [record.levelno for record in lines] == [logging.INFO], [record.getMessage() for record in lines]
    assert "left before the answer" in lines[0].getMessage()


def test_no_answer_to_a_connected_client_stays_an_error(caplog):
    messages = iter([{"type": "http.request", "body": b"", "more_body": False}])

    async def receive():
        message = next(messages, None)
        if message is None:
            await asyncio.sleep(3600)  # the client stays
        return message

    with caplog.at_level(logging.DEBUG), pytest.raises(RuntimeError, match="No response returned"):
        _call(_app(_no_answer_while_connected), receive)
    assert any(record.levelno == logging.ERROR and "No response returned" in record.getMessage() for record in caplog.records)


async def _no_answer_while_connected(scope, receive, send):
    return None


def test_a_failed_request_gives_its_time_from_one_clock(caplog):
    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    with caplog.at_level(logging.DEBUG), pytest.raises(ValueError):
        _call(_app(_raises), receive)
    text = next(record.getMessage() for record in caplog.records if "Request EXCEPTION" in record.getMessage())
    assert float(re.search(r"failed in ([\d.]+)s", text).group(1)) < 60, text
