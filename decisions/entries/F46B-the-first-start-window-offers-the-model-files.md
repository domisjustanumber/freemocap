# F46B — The first-start window offers the model files before the quick check

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#start-check](../../current-work-plans/02-pipeline/certification.md#start-check),
2026-12-16 (absorbed at landing; PR: pending). It was accepted on 2026-12-16 (owner).

## Decision

1. **Place.** The Certification dialog shows a section "Model files" above the start check. It lists the absent model
   files of the default detection pipeline, with the source, the licence and the size, and a "Download" button.
2. **One downloader.** The section uses the plan, the consent rule, the routes and the job of
   [ADR-4YW3](4YW3-model-file-download-from-the-pipeline-row.md). Nothing downloads before "Download".
3. **When it shows.** It shows while a file is absent, while a download runs, and after a download of this server
   session. With each file on the system it does not show.
4. **No lock.** The download does not stop the quick check, and an absent file does not refuse it.
5. **Slot.** The shared dialog takes the section through the app value `beforeStartCheck`. An app with no model files,
   for example SkellyCam, gives none.
6. **Setup.** A setup command downloads no model file.

## Reason

- A new user needs the model files before the first recording. Before this decision, the only offer was under the
  "Pipeline" row of the settings.
- The app already has a downloader with a consent step, a progress text and a cancel. A setup command that downloads
  the files makes a second way with no progress and no consent.

## Alternatives rejected

- **A separate pop-up at the first start.** The start check already locks the app at the first start. A second pop-up
  adds a step.

## Not repeated

- The stored decline of skellytracker ADR-S4T7 item 8 is not built. The section shows only in the dialog, so it does
  not come back by itself.

## Open work

None.
