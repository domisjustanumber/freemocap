# 3YWF — The Certification dialog shows a hung check after 180 s and a stopped server, and its icon stops

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#the-locks](../../current-work-plans/02-pipeline/certification.md#the-locks),
2026-12-09 (absorb at landing; PR: pending). It was accepted on 2026-12-09 (owner, Q217 to Q219).

## Decision

This entry builds item 2 of [ADR-X7JD](X7JD-menu-actions-locked-during-the-certification-locks.md) in the
Certification dialog. The dialog finds each state from what the client observes now. It keeps no state of an old
connection or an old check.

1. **Progress.** Each change of `certification.run` in the server state is progress. The same run again is not
   progress.
2. **Hung.** The check is hung when the client is connected, a check runs, and its run did not change for 180 s
   (`HUNG_AFTER_MS`). The dialog then shows the line "The check hung: no progress for 3 minutes. Close FreeMoCap, then
   start it again and try again."
3. **Server stopped.** The server stopped when the connection is lost and the last state before the loss had a
   running check. The dialog then shows the line "The server stopped. Close FreeMoCap, then start it again and try
   again."
4. **The animation.** The running icon turns only while neither line shows. In the two states it stops
   (`animation-play-state: paused`). After the loss, the client clears the server state at its first new try of the
   connection (5 s). Then no row turns.
5. **Recovery.** Progress clears "hung" at once and starts the 180 s again. A new connection clears "server stopped".
   No line gates a request, and no control changes its label or becomes disabled.
6. **Place.** The line is under the sub-title of the dialog. The header comment of `CertificationDialog` states these
   states and rules. The logic is `CheckWatch` in `freemocap-ui/src/hooks/useCheckWatch.ts`.

## Reason

- The owner decided (2026-12-09): "the Certify UI must show everything the user needs during a check, in a minimal
  way. So It shows tests hung or failed or server crashed. It also shows an animation when running that will freeze if
  it hung as well. If it fails, the user can close the UI which should take the server with it, then re-launch and try
  again."
- The owner agreed (Q217 to Q219) to: hung after 180 s; the loader stops; a "The server stopped" line; the states in
  the docstring of the dialog.
- The server sends no time of the last progress. The client sees each new run, so it can measure the time since the
  last change itself. No server or message change is necessary.
- The states come from the current observation, so they clear by themselves
  ([Client recovery and stable controls](../../current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls)).

## Consequences

- A single check that runs for more than 180 s with no new progress message shows "hung" until its next progress. The
  run changes only when a package sends a progress message. The longest bounds of one check are 600 s
  (`PAIR_TIMEOUT_SECONDS`, `BLENDER_EXPORT_TIMEOUT_SECONDS` of the full level). `[NV]`: if a real check is silent for
  180 s.
- When the WebSocket stays open but the server does not answer, the dialog shows "hung", not "server stopped".
- The texts of items 2 and 3 are not confirmed by the owner. The words "The server stopped" are the owner's.

## Evidence

- `freemocap-ui/src/hooks/useCheckWatch.test.ts`: four unit tests with the fake timers of `node:test` (179.999 s no
  alarm, 180 s hung, progress clears and restarts, the drop and the new connection, no alarm with no check).
- `freemocap-ui/e2e/certification-check-watch.spec.ts`: the whole app from source in Chromium, with the Playwright
  clock and a routed WebSocket. It checks the two lines, the paused icon, the clear after progress and after a new
  connection, and that "Start now" stays enabled.
- `[NV]`: a real check, a real crash of the server and the Electron app. No real run was made.

## Open work

[open-work.md](../open-work.md)
