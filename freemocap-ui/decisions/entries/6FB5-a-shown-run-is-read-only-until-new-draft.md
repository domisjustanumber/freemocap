# 6FB5 — A shown run is read-only until "New draft"

**Status:** absorbed into [freemocap-ui/e2e/processing-inputs-lock.spec.ts](../../e2e/processing-inputs-lock.spec.ts),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (the owner agreed (Q179), in the UI review).

## Decision

The owner agreed (Q179) to this item: "ticks of the shown run are read-only until "New draft"".

1. The shown run is the run that the Mocap processing window started, from the first task snapshot that reports it with
   its plan, until the user clicks "New draft". `src/components/mocap-setup/mocap-setup-modal.tsx` holds it as
   `run`.
2. While a run is shown, the processing inputs are locked. This is the lock of
   [ADR-M90X](M90X-lock-processing-inputs-while-the-take-is-in-use.md) and its context `ProcessingInputsLocked`:
   each stage tick and the other inputs that the Process request reads. The lock stays when the run is finished
   (`complete`, `failed` or `cancelled`). The window shows no line "in use" for it.
3. While a finished run is shown, "Process Mocap" is disabled and its tooltip reads "This window shows a finished run.
   Click "New draft" to change the settings and process again."
4. "New draft" returns to the draft. The ticks and the other inputs of the draft change again, unless
   `recording_owners` lists the take.
5. The window does not lock while it waits for the first report of its run. It also does not lock when the server
   reports the run with no plan, because then no "New draft" shows.

## Reason

- The owner agreed to the item.
- The window draws a shown run from its own plan. A tick that changes under a finished run does not change that run,
  and it shows a draft that the graph does not show.
- The design of the window has three states: draft (editable), launched (an immutable copy of the plan) and finished
  (an inspection surface; "New draft" returns to editing). See section 6.1 of
  `experiments/executable_graph_lab/production_view/DESIGN-SESSION-HANDOFF.md`.
- The lock reuses the lock of ADR-M90X, so the outline, the list and the graph lock together.

## Evidence

Code facts before this change: `mocap-setup-modal.tsx` set `locked = active || held`. `active` is true only for a
`queued` or `running` run, so the ticks of a finished, shown run were free.

Tests (2026-12-09, Windows 11, Playwright 1.63.0, Chromium, fake server answers): the test "the ticks of a shown run
stay read-only until "New draft"" of `e2e/processing-inputs-lock.spec.ts` passes with the change and fails without it.
`[NV]`: the lock with a real run of a take in the real app.

## Alternatives rejected

- Lock only the stage ticks: the list would then take setting changes under a finished run, and the lock of ADR-M90X
  would split into two kinds.
- Lock while the window waits for the first report of its run: a run that the server reports with no plan shows no
  "New draft", so the inputs would stay locked with no way out.
