# X7JD — The whole app is locked during the lock of the start check and of the full benchmark, and the dialog shows what the user needs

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

1. **Changed rule (YZC3 item 5): the whole app is locked.** During the lock of the start check and during the lock of
   the full benchmark, the whole app is locked. The server connection panel, the log terminal and the actions of the
   Electron menu are locked too. Only the certification dialog stays usable. One gate (`appLocked`) covers the two
   locks ([The locks](../../current-work-plans/02-pipeline/certification.md#the-locks)).
2. **The dialog shows what the user needs.** During each lock, the certification dialog must show all that the user
   needs during a check, in a minimal way:
   - an animation while the check runs. The animation must freeze when the check hangs;
   - the state "hung";
   - the state "failed";
   - the state "server crashed".
3. **The way out.** When a check fails or hangs, the user can close the app. The close of the app must stop the
   server. The user then starts the app again and tries again.
4. **Kept rules.** These headings state the other rules of YZC3, and they stay:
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

- YZC3 item 5 kept the server connection panel, the log terminal and the Electron menu usable during the lock of the
  start check. [ADR-5ZRX](5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md) item 5 made the lock of the full
  benchmark the same as the lock of the start check, with one gate that covers the menu actions. The two entries did
  not agree.
- The owner decided (2026-12-09): "No, the Certify UI must show everything the user needs during a check, in a
  minimal way. So It shows tests hung or failed or server crashed. It also shows an animation when running that will
  freeze if it hung as well. If it fails, the user can close the UI which should take the server with it, then
  re-launch and try again."

## Consequences

- The user cannot use the server connection panel or the log terminal during a lock. A hung check or a crashed server
  has no repair in the app. The way out is a close and a new start of the app.
- The lock of the connection panel, the log terminal and the menu actions is built. The states "hung" and "server
  crashed" and an animation that freezes when the check hangs are not built. [open-work.md](../open-work.md) lists
  them.

## Evidence

- `appLocked` in `freemocap-ui/src/services/server/full-benchmark.ts` is true while `start_required` is true or while
  a full benchmark runs and is not cancelling.
- `useMenuActions` in `freemocap-ui/src/hooks/useMenuActions.ts` does not listen to the menu actions while
  `appLocked` is true.
- In `freemocap-ui/src/app/AppContent.tsx`, the `inert` layer of `appLocked` holds the whole layout, the connection
  panel and the log terminal included. In `freemocap-ui/src/components/certification/CertificationDialog.tsx`, the
  `block` layer of the required dialog takes each pointer event over the whole window.

## Open work

[open-work.md](../open-work.md)
