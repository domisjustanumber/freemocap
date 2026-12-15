# KW7P — The start check locks by platform, not by version, and one record is written at the end of a finished run

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#start-check](../../current-work-plans/02-pipeline/certification.md#start-check),
[current-work-plans/02-pipeline/certification.md#full-benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark),
[current-work-plans/02-pipeline/certification.md#crash-record-and-incomplete-reports](../../current-work-plans/02-pipeline/certification.md#crash-record-and-incomplete-reports),
2026-12-14 (absorb at landing; PR: pending). It was accepted on 2026-12-14 (owner).

## Decision

This entry changes items 1, 2, 4, 6 and 9 of [ADR-YZC3](YZC3-start-check-required-run-and-lock.md). These items
are the rules that [ADR-X7JD](X7JD-menu-actions-locked-during-the-certification-locks.md) kept and that
[Start check](../../current-work-plans/02-pipeline/certification.md#start-check) and
[Full benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark) item 2 state.

1. **Platform.** The lock key is the platform: `host.os.key` of report format 3.10, for example `windows-11-x86_64`.
   `platform_key()` in `freemocap/system/certify/start_check.py` reads it from `_host()` of
   `freemocap/certification.py`, the function of the report writer. This is the one call site of the key.
2. **Unlocked (changed items 1 and 2).** The app is unlocked when a finished start check of this platform is
   recorded, or a reviewed row covers this platform. The versions of freemocap, skellycam and skellytracker take no
   part. A reviewed row is `{"platform", "kind": "full", "issue", "reviewed"}`. `REVIEWED_OS_ROWS` stays empty, so
   no row needs a migration.
3. **One record at the end (changed item 4).** The check child writes one record at the end of a start check that
   has no `cancelled` row. Each result counts. The record is
   `{"format": 2, "platform", "finished_utc", "results", "versions"}`. `versions` is a fact only. The mid-run writes
   of a freemocap pass and of the crash marker are removed.
4. **A crash is finished.** A crash of the check child counts as a finished start check, in the part of each
   package. `crash_record.recover` writes the record.
5. **Old records.** One reader reads the old shape `{"versions", "os", "report" | "crashed"}` and the new shape. It
   converts the old `os` to the platform with no version: Windows 11 when the build is 22000 or more.
6. **A `null` platform.** A finished check records a `null` platform as `null`. A `null` platform matches a record
   of a `null` platform, so it does not lock at each start. It matches no reviewed row.
7. **Cancel (changed item 6).** A cancelled run writes no record. The lock stays after a cancel, also when the own
   part of freemocap passed.
8. **Gate of the full benchmark (changed item 9).** The full benchmark is allowed after a finished start check of
   this platform whose freemocap row is `pass`, of each version (`start_check_needed(full=True)`). A reviewed row and
   "nothing to check" also admit it.
9. **Server fact.** The lock stays `certification.start_required` of the server. The client keeps no gate from an
   old result.
10. **Kept rules.** Item 3 stays in [Start check](../../current-work-plans/02-pipeline/certification.md#start-check)
    and [Levels and run order](../../current-work-plans/02-pipeline/certification.md#levels-and-run-order). Item 5
    stays in [The locks](../../current-work-plans/02-pipeline/certification.md#the-locks). Item 7 stays in
    [User-facing wording and the dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog).
    Item 8 stays in
    [Level quick: the checks of freemocap](../../current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap).

## Reason

- The owner decided Part 1 of the shared certify screens request (2026-12-14, answers C1, C3 to C7 and C23): a
  regular system update or a new version must not lock the app again. Only a new platform locks.
- `host.os.key` is a contract value. skellycam, skellytracker and freemocap give the same key on one system, and
  skellycertify keys the platform evidence by it.
- A mid-run write released the lock at the next start after a run that was cancelled in a later package. A run whose
  freemocap row was `not-run` wrote nothing, so the lock came back after a finished run.
- A crash that locks at each start locks the user out of the app, because the same check crashes again.
- This closes the owner question Q80: an `error` row is one result of a finished run.

## Consequences

- A new freemocap version that breaks on a known platform does not ask for the start check. The Certification button
  still runs it.
- Each user with an old record of the same platform stays unlocked. A user with no record gets one lock.
- A change of the key format in a later release locks each user one time. The reader must accept each key that was
  ever written.

## Alternatives rejected

- **Keep the version set in the rule.** The owner wants one check for each platform (C1).
- **Keep the version set only for the full benchmark gate.** The owner chose "a freemocap pass of each version" (C6).

## Open work

[open-work.md](../open-work.md)
