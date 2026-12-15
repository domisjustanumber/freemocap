# EQ0E — Format 1.13.0: the platform item, failure facts, log windows and the template file

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap](../../current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap),
[current-work-plans/02-pipeline/certification.md#report-file-and-privacy](../../current-work-plans/02-pipeline/certification.md#report-file-and-privacy),
[current-work-plans/02-pipeline/certification.md#crash-record-and-incomplete-reports](../../current-work-plans/02-pipeline/certification.md#crash-record-and-incomplete-reports),
[current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule](../../current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule),
[freemocap/tests/test_certify_failure_facts.py](../../freemocap/tests/test_certify_failure_facts.py),
2026-12-14 (PR: pending). It was accepted on 2026-12-14 (owner, Q2, Q4 and Q7 to Q10 of the design of the automated
certification).

## Decision

freemocap writes skellyspecs report format 1.13.0-alpha.3 (`certify-reports/report-format.md`, ADR-E4S8 and
ADR-26W6 of skellyspecs). It builds on [ADR-H29J](H29J-freemocap-writes-certify-report-format-1-13-0-alpha-2.md),
which wrote 1.13.0-alpha.2, and replaces its item 7: freemocap now writes the `platform` item and
`certify-templates.toml`.

1. `SCHEMA` of `freemocap/certification.py` and of `freemocap/certify_app/report_file.py` is
   `skellycertify.report/1.13.0-alpha.3`. The owner chose the latest format (Q7).
2. Each run writes at most one `platform` item, named `FreeMoCap`, from the checks of `PLATFORM_CHECKS`: `fail` when
   one failed, else `partial` when one did not run, else `pass` (Q4). `host.os.key` is the key of 3.10 from `_os_key()`
   (ADR-H29J). The key takes the real CPU architecture from skellytracker's `native_arch`, as skellytracker's key does, so Python under
   Rosetta or on Windows on Arm still gives `arm64` (owner). `host.os.arch` stays the architecture of Python. freemocap
   writes no `host.recording_disk`, because skellycam measures the disk (Q2).
3. A check that fails writes its failure facts in `facts` only: `error` (the class name), `hresult`, `errno` or `code`
   (skellytracker's `error_numbers()`), `stage` and `exit_code`. A caught error gives the common code `raised` (skellyspecs ADR-9BCA). A `record-only` check that
   raised writes its facts in `facts` too. `specs/certify-checks.yaml` lists the `failure_facts` and the `stages` of
   each check.
4. `certify-templates.toml` is the template file, templates format 1.0.0-alpha.2. It has an entry for each code of
   freemocap. `over-frame-period` has only the result `record-only`. `raised` is in the common file of skellyspecs.
   CI checks it with the checker of skellyspecs at a pinned commit, as a step only (Q10).
5. Each check that does not pass keeps a log window from skellylogs in
   `<base data folder>/certify/logs/<report id>/freemocap/<check>.log`, and the windows of the 5 newest reports stay
   (Q8, Q9).
6. The report file reads the texts of another package from its template file first. Its `- Recording disk:` line and
   its rows of the `platform`, `codec` and `usb-controller` items are ADR-H29J.

## Reason

- The owner chose these parts in the design of the automated certification, so that a failure issue can name the
  failing platform, the failing step and the log lines without a private value.
- One code `raised` with the class name as a fact keeps the codes in a fixed list that the template checker accepts.
  From 1.13.0 a reason code has only lower-case letters, digits and `-` (skellyspecs ADR-9BCA, accepted by the owner).

## Consequences

- The relay of skellycertify must accept a report with a `platform` item before freemocap hands in a report of this
  format (ADR-H29J item 7).
- An old report keeps its schema id and its exception class names as codes. `EXCEPTION_TEXT` stays for them.
- When skellyspecs changes the template rules, `SKELLYSPECS_COMMIT` of `certify-templates.yml` moves to the new
  commit. It points at the commit of skellyspecs ADR-9BCA, and moves to the merge commit when skellyspecs merges it.

## Evidence

- Code facts: `error_facts()`, `_os_key()`, `_host()`, `_platform_items()`, `write_log_windows()` and `REASON_TEXTS` in
  `freemocap/certification.py`; `package_texts()` in `freemocap/certify_app/report_file.py`;
  `keep_report()` in `freemocap/certify_app/report_store.py`; `tools/certify_reason_codes.py`.

## Alternatives rejected

- The exception class name as the code: the template checker refuses a code with an upper-case letter, and a template
  entry for each class name is not possible.
- A template entry for `over-frame-period` with the result `notice`: the check is `record-only`, so the entry would
  not match what the report holds. Templates format 1.0.0-alpha.2 allows the result `record-only` instead.
