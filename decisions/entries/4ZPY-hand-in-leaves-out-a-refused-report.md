# 4ZPY — The hand-in leaves out a refused report

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#report-file-and-privacy](../../current-work-plans/02-pipeline/certification.md#report-file-and-privacy),
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-04 (owner, 2026-12-04).

## Decision

This entry changes item 10 of [ADR-8BP8](8BP8-report-file-and-format-1-10-0.md), and item 2 and the first
consequence of [ADR-7E3C](7E3C-second-privacy-guard-in-the-report-file.md). The other rules of these entries stay.

1. **Leave out, do not refuse all.** At hand-in, `build_shareable_report_file` in
   `freemocap/system/certify/report_file.py` tests each module report alone against privacy rules 1 to 11 and the
   second guard. It leaves out each module report that they refuse, and builds the file from the other reports. When
   it leaves out each report, it refuses the build, and the detail holds each reason. A rule of the whole file, the
   note or the `app` block refuses the whole file, as before.
2. **One file in each step.** The view, the send, the outbox entry, the retry and the issue form use the same file.
   `report_file_for` in `freemocap/system/certify/relay.py` gives the left-out reports. The outbox entry holds only
   the ids of the reports in the file. A relay 200 marks only these reports `covered`, and "opened" marks only these
   reports. A left-out report stays `pending`.
3. **The person is told.** The answer of `POST /certify/hand_in/file` has `left_out`: `report_id`, `code`
   (`privacy-rule` or `private-data`), `rule` and `detail`. The dialog and the report pop-up show
   "Left out of this report file: " and the detail. The file holds no reason.
4. **Sentence.** The detail names the report (the package), the place and the kind. It never quotes the value. Below
   a key that breaks a rule or holds a private value, the place is "a key of <parent>". A refusal by rules 1 to 11
   has the same kind of sentence as the second guard. It keeps the code `privacy-rule`, with the rule number in
   `rule`.

## Reason

- Owner, 2026-12-04: one refused report must not block each hand-in. The dialog has no action that leaves out a
  report.
- The person must see the file that goes out ([ADR-8BP8](8BP8-report-file-and-format-1-10-0.md) item 3). A report
  that is not in the file must not be marked as shared.
- A rule number alone ("4") tells the person nothing.

## Consequences

- A left-out report stays in the list. Each later hand-in leaves it out again and shows its line, and the suffix of
  the Certification button counts it ([open-work.md](../open-work.md)).

## Evidence

- `test_the_shareable_file_leaves_out_each_refused_report_and_builds_from_the_others` in
  `freemocap/tests/test_certify_report_file.py`.
- `test_a_refused_report_is_left_out_stays_pending_and_is_never_marked` in `freemocap/tests/test_certify_relay.py`.

## Open work

[open-work.md](../open-work.md)
