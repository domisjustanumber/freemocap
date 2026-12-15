# XBM5 — Format 1.12.0: the report file shows the text of the owner of each reason code

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#report-file-and-privacy](../../current-work-plans/02-pipeline/certification.md#report-file-and-privacy),
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
[freemocap/tests/test_certify_report_file.py](../../freemocap/tests/test_certify_report_file.py),
[freemocap-ui/src/certify-app-tests/report-markdown.test.ts](../../freemocap-ui/src/certify-app-tests/report-markdown.test.ts),
2026-12-10 (PR: pending). It was accepted on 2026-12-10 (owner, relayed by skellycertify ADR-MC3T; owner, Q324 to
Q326).

## Decision

freemocap writes skellycertify report format 1.12.0 (skellycertify
[ADR-MC3T](https://github.com/domisjustanumber/skellycertify/blob/bb8f5f78c31461f00e2c6a980e014abb3707d1b2/decisions/entries/MC3T-format-1-12-0-readable-reasons-of-checks-that-did-not-pass.md)).

1. `SCHEMA` of `freemocap/certification.py` and of `freemocap/system/certify/report_file.py` is
   `skellycertify.report/1.12.0`. The module report of freemocap, the report of a crash record and the report file
   declare it.
2. Part 8 of the report file is `| Package | Module | Reason |`, with the same rows as before. `Reason` is the text
   for the person of the reason code (`reason_text()`): the text of a common code of spec 5.3 (`COMMON_TEXTS`), else
   the text of the package that owns the code, else `did not pass a check`.
3. A note for the team gives no row. `not-built` is one. Identical rows are one row.
4. freemocap keeps its texts in `REASON_TEXTS` of `freemocap/certification.py`, beside its list of codes in the
   docstring (spec 5.4 and section 9). freemocap owns `reason-lost` also in the report of another package
   (`crash_record.py`). An exception class name as a code of freemocap has the text
   "The check stopped with an error." (`EXCEPTION_TEXT`). An exception class name of another package has no text.
5. The writer reads the texts of another package from the table with the cells `Code` and `Text for the person` of
   `<package folder>/REASON_CODES.md`. It finds the folder with `importlib.util.find_spec`, so no code of the package
   runs. A text that starts with `A note for the team` marks a note for the team. It reads each list one time in a
   process, so the file that the person views is the file that is sent.
6. A text with more than 200 characters, a character that rule 18 does not keep, `://` or `www.` (rule 17) gives
   `did not pass a check`. A missing list, a list with no texts and a form of a code (`ep-<code>`) also give it.
7. skellycam does not ship its texts yet. The writer does not use the camera texts of the UI (`CAMERA_REASON_TEXT` in
   `freemocap-ui/src/services/server/start-check.ts`) for skellycam: the owner moved these texts to skellycam. Each
   code of skellycam that is not a common code reads `did not pass a check` until skellycam ships them.
8. "View reports" finds the warned cameras from the JSON block of the file (`warnedCameras`), by the rule of
   `camera_presentation`. The new part 8 has no `Result` column, so it has no colour. The `Result` cells of the other
   tables, and of the part 8 of format 1.11.0 or earlier, keep their colours.

The owner answered on 2026-12-10: "Q324- Q326 yes".

- Q324: the table of the texts of the freemocap codes in `REASON_TEXTS`, as proposed.
- Q325: an exception class name as the code has the text "The check stopped with an error.".
- Q326: the team-note codes of skellycam show `did not pass a check` until skellycam ships its list.

## Reason

- The owner decided the texts for the person and their source (skellycertify ADR-MC3T). The package that owns a code
  knows what the code means for a person.
- The contract says that the JSON block is the data. The new Markdown has no result and no code, so the pop-up must
  read the JSON block to apply the camera rule. A Markdown rule without the result marks a camera yellow when another
  check failed.
- A small, safe read: a fault of a list of another package can only give the fallback text. It cannot break the
  report file or the privacy rules.

## Consequences

- Until skellycam marks its notes for the team, a failed check of skellycam with such a code (for example
  `no-native-jpeg`) gets the row `did not pass a check`. Before, the row showed the code.
- Each new code of freemocap needs a text in `REASON_TEXTS`. A test compares the docstring list with it.
- `COMMON_TEXTS` is a copy of the table of 5.3. A test compares it with the skellycertify checkout when the checkout
  is present.
- skellycertify section 9 names the docstring of `freemocap/certification.py` as the place of the list of freemocap.
  The texts are in `REASON_TEXTS` in the same file.

## Evidence

- Code facts: `reason_text()`, `package_texts()`, `code_texts()` and `text_ok()` in
  `freemocap/system/certify/report_file.py`; `REASON_TEXTS` in `freemocap/certification.py`; `warnedCameras` in
  `freemocap-ui/src/services/server/report-markdown.ts`.
- The skellytracker list `skellytracker/REASON_CODES.md` and the skellycam list `skellycam/REASON_CODES.md` have no
  column `Text for the person` on 2026-12-10.

## Alternatives rejected

- Use the camera texts of the UI for skellycam: the owner moved these texts to skellycam.
- Keep a team-note list of skellycam codes in the writer: the package that owns a code marks it.
- Colour the `Reason` cell of part 8: the cell is a text for the person and does not tell the result.

_Edited 2026-12-14 (PR: pending): link repair._
