# Decision log of `freemocap/`: historical entries

These entries are `rejected`, `superseded by XXXX`, `absorbed into <path>#<anchor>`,
`evidence; used by XXXX`, `evidence; replaced by XXXX` or `done`. They are not in the read path. Read an entry here only to find
the reason for a decision. The [index](README.md) has the Active and Proposed entries. The Rules are
in the root log: [root Rules](../../decisions/README.md#rules).

### Historical

| # | Decision | Status |
|---|----------|--------|
| [7YH7](entries/7YH7-planar-points-for-one-camera-with-a-non-applicable-calibration.md) | One camera with a non-applicable calibration gets planar points | absorbed into [freemocap/tests/calibration/test_calibration_state_latch.py](../tests/calibration/test_calibration_state_latch.py), [freemocap/tests/calibration/test_streaming_reference_frame.py](../tests/calibration/test_streaming_reference_frame.py) |
| [SNA3](entries/SNA3-the-stop-of-the-server-waits-5-s-for-open-requests.md) | At a stop, the server waits at most 5 s for open requests, then runs its shutdown | absorbed into [freemocap/tests/test_server_failure.py](../tests/test_server_failure.py) |
| [Z7EQ](entries/Z7EQ-full-benchmark-requests-the-opencv-checks-on-macos-and-linux-only.md) | Full benchmark: OpenCV checks of skellycam on macOS and Linux only | absorbed into [current-work-plans/02-pipeline/certification.md#full-benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark) |
