# D2XS — Certification dialog: a footer with three buttons, and the texts of the owner's mockup

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
[freemocap-ui/src/components/certification/certification-dialog.test.tsx](../../freemocap-ui/src/components/certification/certification-dialog.test.tsx),
2026-12-10 (PR: pending). It was accepted on 2026-12-10 (owner, the mockup and Q319 to Q322, relayed by the
coordinator).

## Decision

The owner edited the mockup of the Certification dialog (2026-12-10). These are the owner's changes:

1. The sub-title while the start check is required reads: "Before FreeMoCap can start, we just need to verify a few
   things work on your system, as we have not seen some parts of it before."
2. The cancel button of the quick checks reads "Cancel checks".
3. The share heading ("Help FreeMoCap by sharing your (anonymous) results") is white and bold. The invitation
   paragraph under it is grey.
4. The note label reads: "Anything you'd like to tell us about your system or cameras?"
5. The privacy line comes before the line "Letters, numbers and basic punctuation are kept; ...". Both are directly
   under the note box.
6. The sharing part has no "View report" and no "Submit report(s)" button.
7. The footer has three buttons: "Do not send + Continue" (grey), "View reports" (grey) and "Send reports + Continue"
   (teal).

The owner's answers:

- **Q319.** The new text replaces only the sub-title of the required start check. The sub-title when the dialog opens
  from the Certification button does not change.
- **Q320.** The footer has the same three buttons in each mode. "Continue" opens FreeMoCap after a start check, and it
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
- "View reports" opens the report pop-up with one file for all pending reports, as "View report" did.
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
reports and to go on.

## Consequences

- The dialog does not offer to make a hand-in pending again. A person who opened the issue form and did not send the
  issue cannot undo the "opened" state in the UI. The route `not_sent` stays.
- In the locked state after a cancel, the pending reports show with no send button. They can be sent when the
  footer shows.
- The owner's invitation paragraph still names "the Submit report button" and "the View report button". It does not
  change without the owner.
