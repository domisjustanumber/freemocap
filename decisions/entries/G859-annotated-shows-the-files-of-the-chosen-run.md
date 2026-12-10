# G859 — "Annotated" shows the files of the chosen run

**Status:** absorbed into [freemocap/tests/test_annotated_take_video.py](../../freemocap/tests/test_annotated_take_video.py),
[freemocap-ui/e2e/annotated-run-videos.spec.ts](../../freemocap-ui/e2e/annotated-run-videos.spec.ts), 2026-12-09
(PR: pending). It was accepted on 2026-12-09 (the owner agreed (Q190), in the UI review).

## Decision

The owner agreed (Q190) to this item: ""Annotated" shows the files of the chosen run".

1. **Files of a run.** The annotated videos of run N are the videos in the folder that `run_output_path` gives for
   run N: `annotated_videos/` for run 0, `annotated_videos/run-<N>/` for each other run
   ([ADR-JN12](../../freemocap/decisions/entries/JN12-annotated-take-videos-in-mjpeg-mkv.md)).
   `annotated_video_folder` of `freemocap/core/playback/media_selection.py` gives the folder.
2. **Server.** The playback bundle gives the annotated videos of each run of the manifest in `videos.annotated_runs`,
   by run id. With no manifest, it gives run 0. `videos.sources["annotated"]` is the set of the selected run of the
   manifest, so the preferred source follows that run. The bundle media hold the annotated media of each run. A
   stream URL of run N other than 0 has `run_id=N`. The video route and its browser stream read the folder of that
   run. The playback manifest route gives each run only its own annotated media.
3. **Chosen run.** The chosen run is the run that the viewport shows ("Result", `selectRun` of
   `RecordingPlaybackProvider`). It starts at `selected_run_id`.
4. **UI.** On "Annotated", the tiles show only the set of the chosen run. A run with no annotated videos shows the line
   "Run N has no annotated videos." and no tile. It never shows the files of another run. The switch offers
   "Annotated" when one run has a valid set, so "Raw" stays one click away.
5. This entry does not decide when a run records annotated videos, or the source that a take opens in. The freemocap
   team decides them (the item "Annotated videos" of [open-work.md](../open-work.md)).

## Reason

- The owner agreed to the item.
- Before this change, the bundle and the manifest read only `annotated_videos/`. "Annotated" played the files of run 0
  for each run, and the files of run N were not listed or streamed.
- One folder rule (`run_output_path`) serves the writer and the readers, so they cannot disagree.

## Evidence

Tests (2026-12-09, Windows 11):

- `freemocap/tests/test_annotated_take_video.py`, test `test_each_run_lists_and_streams_only_its_own_annotated_videos`
  (pytest, synthetic take, runs 0, 1 and 2, fake manifest): passes.
- `freemocap-ui/e2e/annotated-run-videos.spec.ts` (Playwright 1.63.0, Chromium, fake server answers): passes with the
  change and fails without it.
- `[NV]`: a real take with two processing runs that both write annotated videos, played in the real app.

## Alternatives rejected

- Keep `sources["annotated"]` as the only list and fetch the bundle again for each run choice: one request for each
  choice, and the run choice is a viewport state that the server does not know.
- Hide the switch when the chosen run has no annotated videos: the user can then stay on an empty "Annotated" view
  with no "Raw" button.
- Show the files of run 0 when the chosen run has none: the item forbids the files of another run.
