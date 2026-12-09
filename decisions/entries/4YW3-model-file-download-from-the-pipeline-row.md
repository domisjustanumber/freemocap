# 4YW3 — Download of the model files of the chosen pipeline, from the "Pipeline" row

**Status:** absorbed into [freemocap/tests/test_model_download.py](../../freemocap/tests/test_model_download.py),
[freemocap-ui/src/components/mocap-setup/model-files-note.test.tsx](../../freemocap-ui/src/components/mocap-setup/model-files-note.test.tsx),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner,
Q146 to Q150).

## Decision

1. **Row state.** Under the "Pipeline" row of `DetectorSettingRows` (realtime and posthoc), a note shows the state of
   the model files of the chosen pipeline. The state comes from `plan_pipeline_download` of skellytracker, not from
   `available`. The files are present only when the plan has no item and no `no_address` file. Else the note shows
   "Model files not on this system" and "Download". No code reads a reason text of skellytracker.
2. **Dialog.** "Download" reads a fresh plan and opens "Download model files": "freemocap downloads these files from
   <host>. They stay on this system.", one row for each absent file (tick box, file name, precision text, licence id of
   the model, size), the total of the ticked files, "Download" and "Cancel". Each file is ticked at first. There is no
   accept step for the licence. fp16 is "for GPU providers"; fp32 is "for the CPU provider". When an absent file of a
   precision is not ticked, a line says "With these files only, a run on the CPU provider cannot start." (fp32) or
   "... on a GPU provider cannot start." (fp16). Sizes are in MB with one decimal (`megabytes`, 1 MB = 1,000,000 bytes).
3. **Routes** (`freemocap/api/http/onnx/model_files_router.py`; no path or address in an answer):
   `GET /freemocap/onnx/model_files?rtmpose_pipeline=` gives `files` (`name`, `filename`, `model`, `size`,
   `precision`, `bytes`, `licence`), `total_bytes`, `hosts`, `no_address` and `complete` (422 for an unknown choice).
   `POST /freemocap/onnx/model_files/download` (`rtmpose_pipeline`, `files`) answers 202. `DELETE` of the same path asks
   the job to stop.
4. **Consent rule** ([ADR-5ZRX](5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md) item 4). A file name is
   `<model key>:<filename>`. The request lists the ticked names. The server downloads exactly the items of its own fresh
   plan whose name the request lists. It never uses an address from a client.
   - A ticked name of a file of the pipeline (each precision of the size of each model node) that the plan does not list
     is on this system now. The server skips it.
   - A ticked name that is not a file of the pipeline gets 409 `download-not-in-plan`. Nothing starts.
   - An unticked file does not download. A request with no name gets 422 `download-no-files`.
5. **Job.** One download at a time for the app; a second start gets 409 `download-running`. `ModelDownloadManager`
   (`freemocap/core/tracking/model_download.py`) runs it in a thread with a `threading.Event` cancel, as the EP pack
   install does. It takes no `PipelineHold`: it does not stop a pipeline, a check or an EP pack install, and they do not
   stop it. `app_state.model_download` (`ModelDownloadRun`) has `rtmpose_pipeline`, `state` (`running`, `cancelling`,
   `done`, `failed`, `cancelled`), `bytes_done` and `total_bytes` of the whole job, `current_file`, `error` (the text of
   skellytracker), `error_code` (the `code` of `ArtifactDownloadError`) and `downloaded`. The last state stays, in memory
   only. The note shows "Not enough free disk space for the model files." for `disk-full`, "No connection to the
   download host." for `offline`, and the text of skellytracker for each other failure.
6. **Stable controls.** The note reads the plan when it opens, and when the pipeline, the server identity, the
   connection or the end of a job changes. A late answer of an older read, start or server changes nothing. "Download"
   keeps its label and a failure does not disable it. A failure shows its text next to the row; the next click reads a
   fresh plan. A running job shows "Downloading <file>: <done> MB of <total> MB" and "Cancel", or "Cancelling".
7. **Subset.** `dataclasses.replace(plan, items=...)` goes to `download_models`, which reads only `plan.items`
   (skellytracker confirmed it).
8. **Cancel.** The job catches the public `DownloadCancelledError` of `skellytracker.core.detectors` (skellytracker
   38ccc3d8, local, not pushed). freemocap needs that commit.
9. **No cache to refresh.** Core keeps no cache of model availability. skellytracker scans the catalog at each call.
10. A prompt at the first start of the app is not part of this entry (skellytracker ADR-S4T7 item 8).

## Reason

- The owner asked for it (Q146 to Q150). The user sees the source and the size first, and gets no download that the
  consent did not list ([ADR-5ZRX](5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md)).
- skellytracker calls a pipeline available when one precision is present. In its `ep_catalog.yaml` (38ccc3d8) `cpu` has
  `precision_order: [fp32]` and each GPU EP has `[fp16, fp32]`, so one precision alone stops one provider class. No
  public call maps a precision to a provider class: the two texts are fixed.
- The download writes only to the download folder of skellytracker, under its locks. A hold would stop work for no
  reason.
- Each message holds the full job state ("Client recovery and stable controls" of the message protocol).

## Consequences

- skellytracker 38ccc3d8 (local, not pushed) repairs two faults: a cancel now also ends a wait before a new attempt,
  and a full disk gives `disk-full`, not `offline`.
- skellytracker verified a real download from `prod` for its API (skellytracker ADR-BSP7).
- `[NV]`: a real download through the routes and the UI of freemocap; the absent state on a real system; the High res
  pipeline on a GPU execution provider.

## Alternatives rejected

- `available` for the row state, an address in the request, a `PipelineHold`. See Reason.

## Not repeated

- A catch of the private `CancelledError` of `skellytracker.core.eps._download`: `download_models` does not raise it
  since skellytracker 38ccc3d8.

## Open work

See [open-work.md](../open-work.md).
