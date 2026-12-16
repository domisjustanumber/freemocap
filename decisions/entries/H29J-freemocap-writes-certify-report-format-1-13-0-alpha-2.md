# H29J — freemocap writes certify report format 1.13.0-alpha.2

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#report-file-and-privacy](../../current-work-plans/02-pipeline/certification.md#report-file-and-privacy),
[current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule](../../current-work-plans/02-pipeline/certification.md#build-identity-facts-and-the-tree-rule),
[specs/certify-checks.yaml](../../specs/certify-checks.yaml),
[freemocap/tests/test_certify_checks_list.py](../../freemocap/tests/test_certify_checks_list.py),
2026-12-14 (PR: pending). It was accepted on 2026-12-14 (owner).

## Decision

freemocap writes the certify report format `skellycertify.report/1.13.0-alpha.2` of skellyspecs
`certify-reports/report-format.md` (skellyspecs
[ADR-E4S8](https://github.com/domisjustanumber/skellyspecs/blob/88c9410803b14651cb08275fb9cfcfe2ae9c70e8/certify-reports/decisions/entries/E4S8-format-1-13-0-platform-codec-usb-controller-and-host-fields.md),
[ADR-P5TB](https://github.com/domisjustanumber/skellyspecs/blob/88c9410803b14651cb08275fb9cfcfe2ae9c70e8/certify-reports/decisions/entries/P5TB-format-1-13-0-failure-facts.md)).

1. `SCHEMA` of `freemocap/certification.py` and of `freemocap/system/certify/report_file.py` is
   `skellycertify.report/1.13.0-alpha.2`. The module report of freemocap, the report of a crash record and the report
   file declare it. freemocap writes this pre-release until a program release writes `1.13.0` (skellyspecs
   [ADR-YA05](https://github.com/domisjustanumber/skellyspecs/blob/88c9410803b14651cb08275fb9cfcfe2ae9c70e8/decisions/entries/YA05-skellyspecs-owns-each-file-format-version.md)).
2. `host.os.key` is the OS key of spec 3.10, and `host.os.distro` is the `ID` of `/etc/os-release` on Linux, else
   `null`. `_os_key()` of `freemocap/certification.py` makes them with the rule of `_os_key()` of skellytracker.
   Each item of `host.gpus` has `driver_stack` from `probe_host()` of skellytracker.
3. A check that fails on a caught exception has `facts`: `error`, and `hresult`, `errno` or `code` when the error
   has a number. `error_numbers()` of skellytracker gives them. `numbers` keeps the measurements. A check that does
   not fail has no `facts`. A row of `cleanup` has no `facts`.
4. The crashed check of the report of a crash record has the exit code of the certify child in `facts.exit_code`,
   not in `numbers`.
5. Each entry of `specs/certify-checks.yaml` has `failure_facts`. A test fails when an entry lists a fact that
   freemocap does not write or that the word list of skellyspecs does not have, and when a failed check writes a fact
   that its entry does not list.
6. The report file prints `- Recording disk:` when a module has `host.recording_disk`. The component table also has a
   row for each `platform`, `codec` and `usb-controller` item (spec 4.2 parts 3 and 6).
7. freemocap does not write `host.recording_disk`, the `platform` item or `certify-templates.toml` yet. Each is
   optional in 1.13.0. The relay of skellycertify refuses a report with a `platform` item today.

## Reason

- The owner approved the step on 2026-12-14. skellytracker writes 1.13.0-alpha.2 (skellytracker ADR-A0Z2). A writer
  that declares 1.13.0-alpha.2 writes all of its rules, also the facts of a failure (spec 5.8 rule 9).
- One OS key for each system lets skellycertify group the evidence of all packages of one system.
- `_os_key()` of skellytracker is private. A local copy of the same rule is smaller than a request for a new public
  call, and the spec gives the rule in full.

## Consequences

- A reader that takes `error` or `exit_code` of a failed check of freemocap from `numbers` must read `facts`.
- The OS key of freemocap and of skellytracker must stay equal. A change of the rule in spec 3.10 changes both.
- The OS key of Linux and of macOS ran on fakes only. [NV] until a certify report gives them.

## Alternatives rejected

- Call `_os_key()` of skellytracker: it is private, and its form can change without notice.
- Write `exit_code` for a crash of a spawn child of a check: the fact is optional, and `_spawn()` gives no exit code
  today.

## Open work

[open-work.md](../open-work.md)

_Edited 2026-12-16 (PR: pending): link repair._
