# Decision log of `freemocap-ui/`: historical entries

These entries are `rejected`, `superseded by XXXX`, `absorbed into <path>#<anchor>`,
`evidence; used by XXXX`, `evidence; replaced by XXXX` or `done`. They are not in the read path. Read an entry here only to find
the reason for a decision. The [index](README.md) has the Active and Proposed entries. The Rules are
in the root log: [root Rules](../../decisions/README.md#rules).

### Historical

| # | Decision | Status |
|---|----------|--------|
| [PKC9](entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md) | The live preview draws through the shared tile; statistics and "Cam N" in the box of the camera view; no statistics box on the image | absorbed into [freemocap-ui/src/services/server/server-helpers/live-tiles.test.ts](../src/services/server/server-helpers/live-tiles.test.ts), [freemocap-ui/src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts](../src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts), [freemocap-ui/src/components/camera-views/camera-view.test.tsx](../src/components/camera-views/camera-view.test.tsx) |
| [783D](entries/783D-live-preview-draws-through-the-shared-tile.md) | The live preview draws each camera through the shared tile; overlays in its draw callback on the main thread; worker pipeline removed | superseded by PKC9 |
| [SHP0](entries/SHP0-electron-version-follows-skellycam-ui.md) | freemocap-ui pins the same Electron version as skellycam-ui | absorbed into [freemocap-ui/AGENTS.md#module-rules](../AGENTS.md#module-rules) |
| [JDH9](entries/JDH9-certification-dialog-layout-and-owner-texts.md) | Certification button and dialog: place, fixed labels, the owner's texts, view-report pop-up, footer, sending | absorbed into [current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog) |
