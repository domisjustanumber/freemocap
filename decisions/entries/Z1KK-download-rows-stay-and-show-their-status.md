# Z1KK — The rows of "Download components" stay in place and show their status, and "Continue" ends the dialog

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#certify-off-and-component-downloads](../../current-work-plans/02-pipeline/certification.md#certify-off-and-component-downloads),
2026-12-17 (absorbed at landing; PR: pending). It was accepted on 2026-12-17 (owner).

## Decision

This decision changes [ADR-NDV8](NDV8-component-downloads-and-certify-off.md) item 2 (the progress and the cancel).

1. **Fixed rows.** After "Download", the table keeps the rows that it had: no row is added, removed, moved or
   resized. The tick boxes lock. The header of the last column changes from "Size" to "Status". An unticked row
   keeps its size.
2. **Status.** The last cell of each ticked row shows its status, as the certify tables do: "Waiting", the turning
   `loader-icon` with the percentage while it downloads or installs, then "Done", or "Failed" or "Cancelled". The
   status comes from the server's state only: `model_download` (`current_file`, `bytes_done`, `state`) and
   `certification.pack_run` and `certification.last_pack_result`. skellytracker downloads the ticked files one after
   the other in the order of the plan, so a row before `current_file` is done and a row after it waits. The text of
   each failure stays under the table.
3. **Cancel.** "Cancel download" and "Cancel install" are in the button line (the footer of the dialog, the line of
   "Download" in the certify dialog), so the body keeps its height.
4. **Continue.** When each ticked item is done, the one footer button is the teal "Continue". It closes the dialog.
   The dialog of a provider choice no longer closes by itself when the install is done.

## Reason

- Owner, 2026-12-17: "The download and install components should mimic the way the certify one did - the list stays
  fixed, and the size column switches to show download status with progress indiator & Done when complete. When all
  installs are complete, the button at the bottom must be a teal Continue".
- A progress line that replaces the table moves the rows, so the person loses the place of each item.

## Consequences

- The dialog keeps its table as it was at "Download" for the server of that "Download". A new server shows the
  table of its own plan.
- The teal button is 2 px lower than a secondary button, so the centred dialog moves 1 px when "Continue" comes.
- `[NV]`: a real download and a real Windows ML install with this view.

## Alternatives rejected

- **The failure text in the status cell.** A long text wraps and makes the row higher. The cell shows "Failed" and
  the text stays under the table.
