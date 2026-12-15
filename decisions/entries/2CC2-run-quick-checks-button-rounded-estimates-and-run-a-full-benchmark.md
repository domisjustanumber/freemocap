# 2CC2 — "Run quick checks" button, estimates rounded to 30 s and "Run a full benchmark"

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#full-benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark),
[current-work-plans/02-pipeline/certification.md#the-locks](../../current-work-plans/02-pipeline/certification.md#the-locks),
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
[freemocap-ui/src/certify-app-tests/start-check-section.test.tsx](../../freemocap-ui/src/certify-app-tests/start-check-section.test.tsx),
[freemocap-ui/src/certify-app-tests/start-check.test.ts](../../freemocap-ui/src/certify-app-tests/start-check.test.ts),
[freemocap-ui/src/certify-app-tests/full-benchmark-consent.test.tsx](../../freemocap-ui/src/certify-app-tests/full-benchmark-consent.test.tsx),
[freemocap-ui/e2e/certification-check-watch.spec.ts](../../freemocap-ui/e2e/certification-check-watch.spec.ts),
2026-12-10 (PR: pending). It was accepted on 2026-12-10 (owner, hand review, relayed by the coordinator).

## Decision

The owner wrote these three changes of the Certification dialog (hand review, 2026-12-10):

1. "Start button should be Run quick checks, then turns into Running... while tests are running and is deactivated
   for clicks until the run finishes, when it turns back into Run quick checks."
2. "Labels on the quick checks can be rounded to 30 seconds and say: x checks, about 30 seconds / y checks, about 1
   minute"
3. "Full benchmark should be "Run a full benchmark" and be teal like the other action buttons"

The owner added to change 1 (2026-12-10): "Running... button should turn to active grey colour - teal is only for
clickable buttons."

The owner added (2026-12-10): "What it checks column header should be "Estimated time". Drop the File report button
from the Quick system checks table to give more space for the status message."

The owner added (2026-12-10): "Once the quick checks have run, the Run quick checks button should say Run quick checks
again and now be grey rather than teal, indicating it is clickable, but is not what we want people to click."

The owner added (2026-12-10): "it is still possible to double click the Start quick checks button and get this error.
The second click after the checks are started should just be ignored. "Quick check could not start: The start check
is running; the quick...."".

The UI applies them so. Item 2 and item 7 of
[User-facing wording and the dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog)
state each rule in full.

1. **Start button.** It reads "Running...", grey (`secondary`) and disabled while the current server state has a run
   of the level quick (`certification.run.level` is `quick`). Else it reads "Run quick checks" and is enabled: teal
   (`primary accent`) while `certification.start_results` is empty or holds a cancelled check (`not-run`,
   `cancelled`), else grey. A refusal, a failed check and the "hung" and "server stopped" lines do not change it.
2. **Double click.** From the click until the start request of this window has its answer, the button reads
   "Running...", disabled, and a second click does nothing. This is a request in flight, not a saved result, so it
   obeys the rule of the self-describing transport. A refusal with `detail.code` `quick-check-running` does not
   show, because the run shows. The server gives the same code while a full benchmark runs: while the state has a run
   of the level full, the refusal shows. Each other refusal shows.
3. **Estimates.** Each row reads "N checks, about T", T rounded to the nearest 30 s and at least 30 s. A package with
   no checks reads "nothing to check". The consent step of the full benchmark keeps "about 6 minutes".
4. **Full benchmark button.** It reads "Run a full benchmark", teal (`primary accent`), always enabled. A result line
   that names no package keeps the name "Full benchmark".
5. **Column header.** The middle column of the check table is "Estimated time".
6. **No "File report" in the table.** A failed row has no button. "File report" of the quick-check panel of the
   processing window still opens the dialog.

The texts are in `CERTIFICATION_TEXT` (`runQuickChecks`, `runningQuickChecks`) and `FULL_BENCHMARK_TEXT`. The estimate
is `planDetail` in `freemocap-ui/src/services/server/start-check.ts`.

## Reason

- The owner decided the three changes in a hand review of the dialog (2026-12-10).
- "Running..." uses the three dots of "Sending...", the other running text of the same dialog.
- The grey uses the existing `secondary` style, so the dialog has no new colour.
- The button follows the current server observation, so it recovers by itself after a run, a restart or a lost
  connection
  ([Client recovery and stable controls](../../current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls)).
  This rule changes the old rule that the start button never disables and never changes its label
  ([ADR-JDH9](../../freemocap-ui/decisions/entries/JDH9-certification-dialog-layout-and-owner-texts.md),
  [ADR-3YWF](3YWF-certification-dialog-shows-hung-and-server-stopped.md) item 5). The rest of those entries stays.
- Teal marks the next step. After a quick check, that is the sharing part or "Continue". The start results are also
  the facts of the row statuses.
- A refusal of a start that met a quick-level run tells nothing new: the run shows in the table.

## Consequences

- While a check hangs, the start button stays "Running..." and disabled, because the server still reports the run.
  The way out is the close of the app ([The locks](../../current-work-plans/02-pipeline/certification.md#the-locks)).
- After a lost connection, the button stays disabled until the client clears the server state, at its first new try
  of the connection (5 s).
- A quick check of one EP pair from the detector settings is also a run of the level quick. The start button shows
  "Running..." during it too. A start refused because of it does not show a refusal.
- A start request with no answer keeps "Running..." until it fails. A stopped server ends it with an error.

## Evidence

The tests of the status line check each rule: the button states and colours, the rounding, the code of a refusal, and
in the e2e spec the hung state, a double click (one request) and the refusal of a running full benchmark.

## Alternatives rejected

- Disable the start button also while a full benchmark runs: the owner did not ask for it, and the server already
  refuses that start with a sentence.
- Hide each refusal `quick-check-running`: a running full benchmark gives the same code, and its refusal must show.
- Match the text of the message: the code is the stable field.
- Show "about 30 seconds" for a package with no checks: the text would be false.

_Edited 2026-12-14 (PR: pending): link repair._
