# Decision log of `freemocap-ui/`

This log records the decisions that apply only to `freemocap-ui/`. The Rules of the root log apply to
this log: [root Rules](../../decisions/README.md#rules). To write an entry, use the root template
[root template](../../decisions/template.md). Read this file and [open-work.md](open-work.md) before you change
a file in this module. Also read the root index and the root open work. Read an entry of
[historical.md](historical.md) only to find the reason for a decision.

## Index

### Active

These entries are `accepted`.

| # | Decision | Status |
|---|----------|--------|
| [JDH9](entries/JDH9-certification-dialog-layout-and-owner-texts.md) | Certification button and dialog: place, fixed labels, the owner's texts, view-report pop-up, footer, sending | accepted |
| [SHP0](entries/SHP0-electron-version-follows-skellycam-ui.md) | freemocap-ui pins the same Electron version as skellycam-ui | accepted |
| [BDY2](entries/BDY2-new-recordings-open-in-the-shared-player-in-electron.md) | New recordings open in the shared player in Electron; route conditions, fallback note, allowed folders | accepted |
| [P9YK](entries/P9YK-auto-launch-asks-the-port-first.md) | The auto-launch of the server asks `/health` of the port first and skips when a server answers; one fired flag for the app | accepted |
| [WHQ3](entries/WHQ3-recording-list-is-read-again-on-new-server-state.md) | The recording list is read again when a recording ends, when the playback page opens and when the connection connects | accepted |
| [QCY3](entries/QCY3-take-playback-draws-the-tracked-2d-points-of-the-selected-run.md) | The playback of a take draws the tracked 2D points of the selected run on each tile, by the row of its image; one switch | accepted |
| [M6VA](entries/M6VA-the-realtime-control-shows-the-start-state-of-the-server.md) | "Real-time processing": starting, running (green), failed (red) or off, from the start task and the pipelines of the server | accepted |
| [XAK5](entries/XAK5-realtime-inclusion-of-a-camera-follows-its-tick.md) | The realtime inclusion icon and request of a camera are on only while it is ticked; an untick keeps the choice for the next tick | accepted |
| [PKC9](entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md) | The live preview draws through the shared tile; statistics and "Cam N" in the box of the camera view; no statistics box on the image | accepted |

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
