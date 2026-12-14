# R8ZH — The Certification dialog shows the report texts of the common reason codes

**Status:** absorbed into [current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
2026-12-14 (PR: pending). It was accepted on 2026-12-10 (owner, Q342; confirmed on 2026-12-14).

## Decision

1. The UI shows a common reason code of the report format (5.3) with the sentence of the report format, word for word and
   as a whole sentence. The table `COMMON_REASON_TEXT` of `freemocap-ui/src/services/server/execution-providers.ts`
   holds the sentences.
2. `not-built` is a note for the team. The UI does not show it as a reason. The text then ends before its colon, for
   example "Not run" or "Quick check did not run".
3. freemocap keeps its own wording only for the codes that are not common codes.
4. `REASON_TEXT.crashed` is now "The check stopped with an error.". This replaces the sentence of item 2 of
   [ADR-NG3E](NG3E-user-facing-wording-of-certification.md).
5. The camera reason texts of [ADR-3BJ7](3BJ7-a-failed-camera-is-a-yellow-warning-when-another-camera-passed.md) do not
   change. They follow the name of a camera and are not whole sentences.

## Reason

The dialog showed a bare code, for example `timed-out`, for a common code with no text. The report file showed a
sentence for the same code. One person reads both, so both must say the same.

## Evidence

- `freemocap-ui/src/services/server/execution-providers.test.ts` reads `COMMON_TEXTS` of
  `freemocap/system/certify/report_file.py` and compares it with the table of the UI.

## Alternatives rejected

- Send the sentence from the server: it needs a new field in the `certification` state for a fixed table.
