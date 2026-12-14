# 4RXT — The download prompt of the first start

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#download-prompt](../../current-work-plans/02-pipeline/certification.md#download-prompt),
2026-12-14 (owner approved the order of work of the [installer builds](../../current-work-plans/installer-builds.md), step
6, and answered the shelved questions on 2026-12-14; PR: pending).

## Decision

The app applies skellytracker ADR-S4T7 item 8. skellytracker never starts a download by itself, so the app asks one
time.

1. **Items.** The prompt lists the EP pack and the model files of the default setup. The pack is the first `add-pack`
   offer of `eps.recommend("performance")` that the app can install: a wheel pack (`source` `pypi`, `azure` or `amd`)
   with the state `not_installed` or `stale`. The model files are the absent files of the default RTMPose pipeline
   (ADR-4YW3). Each item shows its size, its source hosts and its licence. The prompt uses no network.
2. **When.** The server reads one time after it starts whether the prompt is due. It is due when it has an item and no
   answer is recorded for the key of this system. A system with no item gets no prompt and no record.
3. **Record.** `<base data folder>/certify/download-prompt.json` holds the key, the answer (`accepted` or `declined`)
   and the date. The key is the freemocap release and the model of each GPU. A new release or a new GPU shows the prompt
   again. A declined prompt does not come back by itself.
4. **Place.** The prompt is the first section of the Certification dialog, above the start check (shelved question 1).
   `certification.download_prompt` of `app_state` opens the dialog. When the start check is not required, the dialog
   opens with its usual dismiss.
5. **Answer.** Each item has a tick box, ticked when the prompt opens. "Download selected" records `accepted` and starts
   the install of the ticked pack and the download of the ticked model files. "Not now", or nothing ticked, records
   `declined`. A refused start (for example while a check runs) shows its reason. The EP setting and the Pipeline row
   still offer each download. After the answer, the section shows the progress of the downloads that it started.
6. **Quick check after an install.** After each install of a pack that ends `done`, from the prompt or from the EP
   setting, the server starts the quick check of the EP on its GPU when the pair has no valid pass: the performance
   recommendation skips it with `needs_check` (shelved question 3). It does not start while the start check is
   required, because the start check checks each GPU EP with no pass. A refused start leaves the offer of the EP setting
   (ADR-WKE6).
7. **Bundled folders.** Electron sets `SKELLYTRACKER_EP_BUNDLE_DIR` and `SKELLYTRACKER_MODELS_DIR` for the server when
   the resources folder has `eps` and `models` (shelved question 2). A variable that is set already stays.

## Reason

- The minimal installer has no GPU EP and no model files. A user should get both without a search through the settings.
- An EP pack installed before the start check is checked by the start check. So the prompt comes first.
- A record per release and GPU stops the prompt from coming back at each start, and shows it again when the answer can
  differ.

## Consequences

- An offline installer has its pack and its files in the bundled folders, so it has no item and no prompt.
- The high-resolution pipeline is not in the prompt. Its Pipeline row downloads its files (ADR-4YW3).
- A field-test EP is never offered (skellytracker ADR-Z5X7).

## Evidence

- `freemocap/tests/test_download_prompt.py`: the due rule, the record and its key, the start of the ticked downloads,
  the refusals, the offer of the pack, the quick check after an install and the routes, with stand-ins for
  skellytracker. 11 tests pass. **[RUN]** Ubuntu 24.04
- `freemocap-ui/src/services/server/download-prompt.test.ts` and `freemocap-ui/e2e/download-prompt.spec.ts` show the
  items, the ticks, the request and the progress in Electron. **[RUN]** Ubuntu 24.04
- `freemocap-ui/electron/main/services/bundled-folders.test.cjs`: the two variables. **[RUN]** Ubuntu 24.04
- A real download and install from the prompt on a GPU: **[NV]**. This machine has no GPU.

## Alternatives rejected

- **No tick boxes, one Download button.** skellytracker ADR-S4T7 says that the user can select each item.
- **A record of a decline only.** After an accepted prompt with a failed download, the rows of the settings offer the
  download again. A second prompt adds nothing.
- **Each offer of the recommendation.** One install runs at a time. The first offer is the pack that the
  recommendation would choose.

## Open work

See [open-work.md](../open-work.md), "Installers".
