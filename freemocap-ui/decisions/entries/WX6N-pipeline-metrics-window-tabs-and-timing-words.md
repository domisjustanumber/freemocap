# WX6N — The pipeline metrics window: two tabs, a timeline that keeps its height, and timing words

**Status:** absorbed into
[freemocap-ui/src/components/pipeline-metrics/pipelineMetricsState.test.tsx](../../src/components/pipeline-metrics/pipelineMetricsState.test.tsx),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (owner: hand test of 2026-12-09, relayed by the coordinator;
the timing words of rule 5 are a proposal of the coordinator, see [open-work.md](../open-work.md)).

## Decision

The owner's words: "The metrics window must have 2 tabs - the default is timeline view showing only the slower tasks,
with the full list in a second tab. The system information header down to the Dropped timing events stay put. The tabs
go next, then the chart or list below that." And: "the text should indicate it is a metrics display thing, not actual
dropped frames."

1. From the top of `src/components/pipeline-metrics/PipelineMetricsWindowPage.tsx`, these parts stay put: the header
   bar, the system information panel, and the summary lines of `RunSummary` down to the "Dropped timing events" line.
   When the window is short, this part shrinks and scrolls.
2. Under it is a tab bar. It uses `src/components/ui-components/TabbedContent.tsx`, which has the roles `tablist`,
   `tab` and `tabpanel` and `aria-selected`.
3. Tab 1 "Timeline" is the default. It shows `PipelineNetworkTimeline`, which hides the bars under
   `TIMELINE_MIN_BAR_MS` (0.5 ms), and the sentence about that rule. Tab 2 "All stages" shows the table of each stage
   and each capture step (`StageTable`) in a box that scrolls inside.
4. The tab content fills the rest of the window. It keeps a minimum height of 240 px (`TAB_MIN_HEIGHT_PX`), so it
   never has 0 height.
5. The timing lines say that they are about the timing display: "timing of N frame(s) still arriving" in place of
   "N incomplete frame(s)", and "<kind> timing reports <frames> frame(s) behind" in place of "<kind> +<frames>". Both
   have the tooltip "This is about the timing display only. No camera frame is dropped. The dropped-frame count is in
   the server log." The colours do not change.

## Reason

- The owner saw the timeline squeezed to 0 height: the table of stages was above it, and the timeline was the only
  part that could shrink.
- The words "incomplete frame" and "+N" read like lost camera frames. They count timing events only.
- `TabbedContent` existed and nothing imported it. It needed only the roles.

## Alternatives rejected

- A second window or a fold-out for the table: the owner asked for two tabs.

## Open work

See [open-work.md](../open-work.md).
