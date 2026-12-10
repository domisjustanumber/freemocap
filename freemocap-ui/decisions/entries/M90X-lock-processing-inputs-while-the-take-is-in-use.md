# M90X — Lock the processing inputs while the take is in use

**Status:** absorbed into [freemocap-ui/e2e/processing-inputs-lock.spec.ts](../../e2e/processing-inputs-lock.spec.ts),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (the owner agreed (Q172), in the UI review).

## Decision

The owner agreed (Q172) to this item: "lock processing inputs while the take is in use".

1. The take is in use while the latest task snapshot of the server lists it in `recording_owners`. The UI reads it
   with `selectRecordingHeld` of `src/store/slices/pipelines/pipelines-slice.ts`. The server does not need a new
   state: `RecordingAccess` of `freemocap/core/recording/recording_access.py` already holds the take from the
   registration of a posthoc run or a calibration to its release, and the snapshot sends its owners.
2. The run that the Mocap processing window started also locks the inputs while the server reports it `queued` or
   `running`. This lock existed before for the graph settings only.
3. The processing inputs are the inputs of the Mocap processing window (`mode="playback"`) that the Process request
   reads: "Start from", "Save results", each stage switch, the Blender and Exports switches in the outline, the list
   and the graph, and the settings of each section in the list and in the graph.
4. Locked: each switch and drop-down is disabled. The settings of each section are `inert` and dimmed (class
   `locked`, `opacity: 0.7` as in the graph). "Process Mocap" is disabled. The head of the window shows the line
   "The recording is in use by a run. Its processing settings unlock when the run ends." The view switch, the outline
   links and the fold-outs stay usable.
5. The inputs unlock at once when a snapshot does not list the take, also when the first snapshot of a restarted
   server does not list it. A refused request of the client, for example a 409 `recording_busy` answer to Process,
   never locks them.
6. The realtime settings (`mode="recording"`) do not lock.
7. The context `ProcessingInputsLocked` of `src/components/mocap-setup/processing-run-controls.tsx` carries the lock
   from `mocap-setup-modal.tsx` to the controls, so the outline, the list and the graph lock together.

## Reason

- A change of a setting while a run uses the take does not change that run. The locked inputs show this.
- The lock follows the transport invariant ("Client recovery and stable controls" in
  `current-work-plans/03-transport/message-protocol.md`): the UI shows what the server reports now. No earlier
  client error becomes a lock.
- `recording_owners` already exists and already drives the playback page and the exports section, so the window uses
  one meaning of "in use".

## Evidence

Code facts before this change:

- `src/components/mocap-setup/mocap-setup-modal.tsx` locked only the graph settings, by `active`, from the run that
  the window started. The list view, the switches and the drop-downs stayed open while a run used the take.
- `src/services/recording/recording-exports.ts` `RECORDING_BUSY_TEXT` reads "The recording is in use by a run.";
  `src/pages/PlaybackPage.tsx` pauses playback by `recording_owners`.

Tests (2026-12-09, Windows 11, Playwright 1.63.0, Chromium): `e2e/processing-inputs-lock.spec.ts` (3 tests) and
`src/components/mocap-setup/processing-outline.test.tsx` (the lock test) pass. They use fake server answers.
`[NV]`: the lock in the real app with a real run of a take.

## Alternatives rejected

- Lock by the client state `isLoading` of the mocap slice: it is a client guess, and it can stay true after a lost
  message. The invariant forbids it.
- A new server state for "in use": `recording_owners` already gives it.
- `inert` on the whole outline or the whole head: it would also block the outline links and the view switch.

## Open work

The open work is in [open-work.md](../open-work.md).
