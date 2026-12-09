# KFW1 — One "Skeleton detection pipeline" drop-down, and one list of settings sections for both windows

**Status:** absorbed into
[freemocap-ui/src/components/mocap-setup/detector-setting-rows.test.tsx](../../freemocap-ui/src/components/mocap-setup/detector-setting-rows.test.tsx),
[freemocap-ui/src/components/mocap-setup/model-files-note.test.tsx](../../freemocap-ui/src/components/mocap-setup/model-files-note.test.tsx),
[freemocap-ui/src/components/mocap-setup/processing-outline.test.tsx](../../freemocap-ui/src/components/mocap-setup/processing-outline.test.tsx),
[freemocap-ui/e2e/section-list.spec.ts](../../freemocap-ui/e2e/section-list.spec.ts),
[freemocap/tests/test_pipeline_runs.py](../../freemocap/tests/test_pipeline_runs.py),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (owner: hand test of 2026-12-09 and the option list,
relayed by the coordinator).

## Decision

The owner's words: "Skeleton detector must be Skeleton detection pipeline. Pipeline is removed, and the RTMW and RTMW
high res options are set in the Skeleton detection pipeline drop-down." The owner agreed to the option list and to one
list of all sections with fold-outs in the real-time processing settings.

This entry replaces rule 1 of [ADR-77EQ](77EQ-rtmpose-pipeline-choice-and-the-quick-check-runs-default.md) (the
"Pipeline" row) and the row name in the text of rule 1 of
[ADR-V7Y4](V7Y4-user-text-when-model-files-are-absent-at-a-start.md). The other rules of both entries stay.

1. The realtime settings and the posthoc settings of freemocap-ui show one drop-down "Skeleton detection pipeline" in
   the shared `DetectorSettingRows` (`freemocap-ui/src/components/mocap-setup/detector-setting-rows.tsx`). There is no
   separate "Pipeline" row. The drop-down has one explanation for all options.
2. The options are "RTMW", "RTMW high res" and "MediaPipe". The realtime settings also offer "Hands only (MediaPipe)".
3. Each option maps to the pair of values that goes to the server. These values do not change: `detector_type` /
   `detectorType` (`rtmpose`, `mediapipe`, `mediapipe_hands`) and `rtmpose_pipeline` / `rtmPosePipeline` (`default`
   for "RTMW", `high_res` for "RTMW high res"). A MediaPipe option sends only the detector and keeps the saved
   pipeline. This is a merge of two UI option lists. The UI holds no skellytracker key and no detector tree.
4. These stay: the MediaPipe options are disabled when the server gives `mediapipe_unavailable_reason`; the model-files
   note and its download are under the drop-down for an RTMW option; the Execution provider and Device rows show only
   for a detector that takes an EP.
5. The text for absent model files at a start is "Model files not on this system. Download them in the Skeleton
   detection pipeline row of the settings." (`MODEL_FILES_ABSENT` of `freemocap/core/tracking/pipeline_runs.py`).
6. The Mocap processing window and the real-time processing settings share one list of all sections with fold-outs
   beside the outline (`useSectionList` of `freemocap-ui/src/components/mocap-setup/section-list.tsx`).
7. A click in the outline folds the section out and scrolls it to the top of the list. The marked link of the outline
   follows the scroll position: it is the last section whose top is at or above the top of the list. Space under the
   last section lets each section reach the top.
8. In the real-time settings, the list scrolls in its own area and the outline stays in view.
9. A section with `folded` starts folded, and its settings mount only while it is folded out. The streaming outputs
   use it, because their panel asks the server for the outputs.

## Reason

- The owner decided rules 1 to 5 after the hand test. One choice is easier to read than a detector and a pipeline
  that applies to one detector only.
- The real-time settings showed one section at a time. The owner wanted the list of the recording window, with the
  click and the marked link that work.
- The old list marked a section only when it entered the top third of the list. The last sections could not reach
  it, and a click did not fold a section out.

## Consequences

- `realtimepipeline-mediapipedetector-settings.tsx` (the old Skeleton Setup dialog) is deleted. Only an e2e spec
  imported it. That spec now opens the real-time processing settings.
- `[NV]`: the real app with a server and cameras.

## Alternatives rejected

- An IntersectionObserver for the marked link: a scroll handler that reads the tops of the sections is smaller and
  gives one answer for each scroll position.
- A second list for the real-time settings: the owner asked for one shared list.

## Open work

See [open-work.md](../open-work.md).
