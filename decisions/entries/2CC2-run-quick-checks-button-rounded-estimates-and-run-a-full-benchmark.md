# 2CC2 — "Run quick checks" button, estimates rounded to 30 s and "Run a full benchmark"

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#full-benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark),
[current-work-plans/02-pipeline/certification.md#the-locks](../../current-work-plans/02-pipeline/certification.md#the-locks),
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
[freemocap-ui/src/components/certification/start-check-section.test.tsx](../../freemocap-ui/src/components/certification/start-check-section.test.tsx),
[freemocap-ui/src/services/server/start-check.test.ts](../../freemocap-ui/src/services/server/start-check.test.ts),
[freemocap-ui/src/components/certification/full-benchmark-consent.test.tsx](../../freemocap-ui/src/components/certification/full-benchmark-consent.test.tsx),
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

The UI applies them so:

1. **Start button.** The start button of the check table reads "Run quick checks". It is teal (`primary accent`,
   white text). While the current server state has a run of the level quick (`certification.run.level` is `quick`),
   it reads "Running..." and it is disabled and grey. The grey is the `secondary` button style that "Cancel check"
   beside it uses. When that run ends, it reads "Run quick checks" again, teal and enabled. The state of the button comes only from
   the current server state. A refusal, a failed check, the "hung" line and the "server stopped" line do not change
   it. A running full benchmark does not change it: the server refuses a quick start then, and the refusal shows
   beside the button, as before.
2. **Estimates.** Each row of the check table reads "N checks, about T" ("1 check" for one check). T is the
   `seconds_estimate` of the plan of the package, rounded to the nearest 30 s, and at least 30 s: "30 seconds",
   "1 minute", "1 minute 30 seconds", "2 minutes". A package with no checks reads "nothing to check", with no time.
   The downloads and the system changes of the plan follow the estimate, as before. The consent step of the full
   benchmark keeps its own estimate form ("about 6 minutes").
3. **Full benchmark button.** The full benchmark button reads "Run a full benchmark". It has the teal style of the
   other action buttons (`className="primary accent"`, white text). It stays enabled, and its label does not change.
   A result line of a full benchmark that names no package keeps the name "Full benchmark".
4. **Column header.** The middle column of the check table is "Estimated time".
5. **No "File report" in the table.** A failed row of the check table has no button. The status text has the space.
   The pending reports stay in the sharing part of the dialog below. "File report" of the quick-check panel of the
   processing window does not change: it opens the dialog.

The texts are in `CERTIFICATION_TEXT` (`runQuickChecks`, `runningQuickChecks`) and in `FULL_BENCHMARK_TEXT`
(`button`, `crashed`). The estimate is `planDetail` in `freemocap-ui/src/services/server/start-check.ts`.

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
- "About 30 seconds" for a package with no checks would be false, so that row shows no time.

## Consequences

- While a check hangs, the start button stays "Running..." and disabled, because the server still reports the run.
  The way out is the close of the app ([The locks](../../current-work-plans/02-pipeline/certification.md#the-locks)).
- After a lost connection, the button stays disabled until the client clears the server state, at its first new try
  of the connection (5 s).
- A quick check of one EP pair from the detector settings is also a run of the level quick. The start button shows
  "Running..." during it too.

## Evidence

- `freemocap-ui/src/components/certification/start-check-section.test.tsx`: the label, the disabled state and the
  style (teal or grey) with no run, a quick run and a full run.
- `freemocap-ui/src/services/server/start-check.test.ts`: the rounding (10 s, 44 s, 45 s, 75 s, 120 s) and the
  singular.
- `freemocap-ui/src/components/certification/full-benchmark-consent.test.tsx`: the label and the teal class.
- `freemocap-ui/e2e/certification-check-watch.spec.ts`: "Running..." disabled while hung, and "Run quick checks"
  enabled after the state clears.

## Alternatives rejected

- Disable the start button also while a full benchmark runs: the owner did not ask for it, and the server already
  refuses that start with a sentence.
- Show "about 30 seconds" for a package with no checks: the text would be false.
