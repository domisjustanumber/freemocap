# D2XS — Certification dialog: the footer, "View reports" under the list, and the texts of the owner's mockup

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
[freemocap-ui/src/certify-app-tests/certification-dialog.test.tsx](../../freemocap-ui/src/certify-app-tests/certification-dialog.test.tsx),
2026-12-10 (PR: pending). It was accepted on 2026-12-10 (owner, the mockup and Q319 to Q322, relayed by the
coordinator).

## Decision

The owner edited the mockup of the Certification dialog (2026-12-10). These are the owner's changes:

1. The sub-title while the start check is required reads: "Before FreeMoCap can start, we just need to verify a few
   things work on your system, as we have not seen some parts of it before."
2. The cancel button of the quick checks reads "Cancel checks".
3. The share heading ("Help FreeMoCap by sharing your (anonymous) results") is white and bold.
4. The note label reads: "Anything you'd like to tell us about your system or cameras?"
5. The privacy line comes before the line "Letters, numbers and basic punctuation are kept; ...". Both are directly
   under the note box.
6. The sharing part has no "View report" and no "Submit report(s)" button.
7. The footer has three buttons: "Do not send + Continue" (grey), "View reports" (grey) and "Send reports + Continue"
   (teal).

The owner added (2026-12-10), after a look at the dialog:

- "Drop the whole We'd love your help.. paragraph, it's not necessary, it's obvious what things are."
- "View reports button can go under the list of reports, before the "Anything..." sentence."

So the sharing part has no invitation paragraph, and "View reports" (grey) is directly under the list of pending
reports, before the note label. The footer has two buttons: "Do not send + Continue" (grey) and "Send reports +
Continue" (teal). These two notes replace item 7 and the invitation paragraph of the mockup.

The owner's answers:

- **Q319.** The new text replaces only the sub-title of the required start check. The sub-title when the dialog opens
  from the Certification button does not change.
- **Q320.** The footer has the same buttons in each mode. "Continue" opens FreeMoCap after a start check, and it
  closes the dialog when FreeMoCap already runs. When nothing waits to be sent, the footer has only a teal
  "Continue".
- **Q321.** The dialog has no "Not sent" button.
- **Q322.** "Send reports + Continue" closes the dialog only after the send is accepted. When the send fails, the
  dialog stays open with the error and the issue-form fallback.

The UI applies it so:

- While the app is locked, the dialog has no footer. This rule stays: the start check is required (also after a
  cancel), or a full benchmark runs.
- "Do not send + Continue" calls the route `not_sent` with the pending reports, then closes the dialog. The reports
  stay pending, and the server deletes each kept outbox file that holds them, so nothing is sent again.
- "View reports" opens the report pop-up with one file for all pending reports, as "View report" did. It shows only
  when the reports show (`reportsReady`) and the server lists a pending report. It stays clickable during a send, as
  before: the code did not stop a view during a send.
- The send button is grey and disabled while it reads "Sending..." or "Sent!". While the issue form is the main
  choice (`issueFormProminent`), it is grey, as the Submit button was.
- The cancel button of the full benchmark stays "Cancel check".

The [certification spec](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog)
items 2, 7 and 10 to 14 and [Hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in) items 1 and 11
state these rules.
This changes rules of freemocap-ui
[ADR-JDH9](../../freemocap-ui/decisions/entries/JDH9-certification-dialog-layout-and-owner-texts.md) (the bottom
button "Close" or "Continue", the texts of the sharing part and the hand-in buttons) and of
[ADR-2CC2](2CC2-run-quick-checks-button-rounded-estimates-and-run-a-full-benchmark.md) (the text "Cancel check" of
the quick checks). Both are absorbed into the spec. The spec cites this entry beside each changed rule, so they are not
superseded.

## Reason

The owner wrote these texts and the layout. One footer in each mode gives the person one place to decide about the
reports and to go on. "View reports" under the list is next to what it shows.

## Consequences

- The dialog does not offer to make a hand-in pending again. It needs no undo button: the "opened" state comes from
  the issue-form fallback, and the dialog keeps "Issue form opened (Open the issue form again)" and the saved file,
  so the person can still send the issue. The route `not_sent` stays.
- In the locked state after a cancel, the pending reports show with no send button. They can be sent when the
  footer shows.

_Edited 2026-12-14 (PR: pending): link repair._
