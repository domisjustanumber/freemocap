# Decision log of `freemocap/`

This log records the decisions that apply only to `freemocap/`. The Rules of the root log apply to
this log: [root Rules](../../decisions/README.md#rules). To write an entry, use the root template
[root template](../../decisions/template.md). Read this file and [open-work.md](open-work.md) before you change
a file in this module. Also read the root index and the root open work. Read an entry of
[historical.md](historical.md) only to find the reason for a decision.

## Index

### Active

These entries are `accepted`.

| # | Decision | Status |
|---|----------|--------|
| [Z7EQ](entries/Z7EQ-full-benchmark-requests-the-opencv-checks-on-macos-and-linux-only.md) | Full benchmark: OpenCV checks of skellycam on macOS and Linux only | accepted |
| [7YH7](entries/7YH7-planar-points-for-one-camera-with-a-non-applicable-calibration.md) | One camera with a non-applicable calibration gets planar points | accepted |
| [RD7N](entries/RD7N-a-lapped-read-is-a-dropped-frame-in-the-realtime-camera-node.md) | A lapped read is a dropped frame in the camera node; the aggregator counts it and requests the newest frame | accepted |
| [3GQR](entries/3GQR-a-take-calibration-binds-to-live-cameras-by-camera-key.md) | Take sources from the manifest; the TOML holds `camera_key`; the live bind matches by key | accepted |
| [SNA3](entries/SNA3-the-stop-of-the-server-waits-5-s-for-open-requests.md) | At a stop, the server waits at most 5 s for open requests, then runs its shutdown | accepted |

### Proposed

These entries wait for a decision of the user. Section is the section or area of the change, or
`none`.

| # | Decision | Section | Status |
|---|----------|---------|--------|

The entries that are `rejected`, `superseded by XXXX`, `absorbed into <path>#<anchor>`,
`evidence; used by XXXX`, `evidence; replaced by XXXX` or `done` are in [historical.md](historical.md).
The entries that are `evidence` are in [evidence.md](evidence.md).

## Open work

The open work is in [open-work.md](open-work.md).
