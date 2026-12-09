# X7JD — The menu actions are locked during the lock of the start check and of the full benchmark

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#levels-and-run-order](../../current-work-plans/02-pipeline/certification.md#levels-and-run-order),
[current-work-plans/02-pipeline/certification.md#start-check](../../current-work-plans/02-pipeline/certification.md#start-check),
[current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap](../../current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap),
[current-work-plans/02-pipeline/certification.md#full-benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark),
[current-work-plans/02-pipeline/certification.md#busy-rule-and-locks](../../current-work-plans/02-pipeline/certification.md#busy-rule-and-locks),
[current-work-plans/02-pipeline/certification.md#the-locks](../../current-work-plans/02-pipeline/certification.md#the-locks),
[current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog),
2026-12-09 (absorb at landing; PR: pending). It was accepted on 2026-12-09 (owner).

## Decision

This entry supersedes [ADR-YZC3](YZC3-start-check-required-run-and-lock.md). It changes only item 5 of YZC3.

1. **Changed rule (YZC3 item 5).** During the lock of the start check and during the lock of the full benchmark, the
   actions of the Electron menu are locked. The server connection panel and the log terminal stay usable during the
   two locks. One gate (`appLocked`) covers the two locks
   ([The locks](../../current-work-plans/02-pipeline/certification.md#the-locks)).
2. **Kept rules.** These headings state the other rules of YZC3, and they stay:
   - items 1, 2, 4 and 6: [Start check](../../current-work-plans/02-pipeline/certification.md#start-check);
   - item 3: [Start check](../../current-work-plans/02-pipeline/certification.md#start-check) and
     [Levels and run order](../../current-work-plans/02-pipeline/certification.md#levels-and-run-order);
   - the other rules of item 5: [The locks](../../current-work-plans/02-pipeline/certification.md#the-locks) and
     [Busy rule and locks](../../current-work-plans/02-pipeline/certification.md#busy-rule-and-locks) item 3;
   - item 7: [User-facing wording and the dialog](../../current-work-plans/02-pipeline/certification.md#user-facing-wording-and-the-dialog)
     item 2;
   - item 8: [Level quick: the checks of freemocap](../../current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap)
     item 5;
   - item 9: [Full benchmark](../../current-work-plans/02-pipeline/certification.md#full-benchmark) item 2.

## Reason

- YZC3 item 5 kept the Electron menu usable during the lock of the start check.
  [ADR-5ZRX](5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md) item 5 made the lock of the full benchmark the
  same as the lock of the start check, with one gate that covers the menu actions. The two entries did not agree. The
  owner chose the rule of the code: the menu actions are locked.
- A menu action can start work or open a view behind the dialog. The server connection panel and the log terminal
  let the user see and repair the connection during a lock.

## Evidence

- `appLocked` in `freemocap-ui/src/services/server/full-benchmark.ts` is true while `start_required` is true or while
  a full benchmark runs and is not cancelling.
- `useMenuActions` in `freemocap-ui/src/hooks/useMenuActions.ts` does not listen to the menu actions while
  `appLocked` is true.

## Open work

[open-work.md](../open-work.md)
