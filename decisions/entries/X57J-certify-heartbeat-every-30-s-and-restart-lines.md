# X57J — A running certify check sends a heartbeat every 30 s; "hung" means no progress and no heartbeat for 180 s

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#the-locks](../../current-work-plans/02-pipeline/certification.md#the-locks),
2026-12-10 (absorb at landing; PR: pending). It was accepted on 2026-12-10 (owner, Q329 to Q331).

## Decision

This entry changes two rules of [ADR-3YWF](3YWF-certification-dialog-shows-hung-and-server-stopped.md). The other
rules of ADR-3YWF stay. [The locks](../../current-work-plans/02-pipeline/certification.md#the-locks) states them.

1. **Heartbeat.** While a certify check runs (the start check, a quick check of one pair or the full benchmark), the
   server counts `certification.run.heartbeat` up by 1 every 30 s (`HEARTBEAT_SECONDS` in
   `freemocap/system/certify/quick_check.py`). It counts only while the process of the check is alive
   (`QuickCheckJob.is_alive`). `QuickCheckManager.refresh` does it. The run starts at 0. The run, and with it the
   heartbeat, goes away when the check ends.
2. **Hung.** Each new heartbeat value is a change of `certification.run`, so it starts the 180 s of the dialog again
   (`runKey` and `CheckWatch` in `freemocap-ui/src/hooks/useCheckWatch.ts`). The check is hung when the client is
   connected, a check runs, and for 180 s no progress and no heartbeat came.
3. **The two lines.** The hung line is "The check hung: no progress for 3 minutes. Restart FreeMoCap and try again."
   The server-stopped line is "The server stopped. Restart FreeMoCap and try again."
4. **After a restart.** The rows of the dialog keep "Not run in this session" after a server restart. This does not
   change.

The field is in the message model (`CertificationRun.heartbeat`) and in the client contract
(`CertificationSchema` in `packages/freemocap-client/src/transport/message-contract.ts`). Each message holds the full
run. No new message kind is necessary.

## Reason

- The owner decided Q329 (2026-12-10) with these two lines: "The check hung: no progress for 3 minutes. Restart
  FreeMoCap and try again." and "The server stopped. Restart FreeMoCap and try again."
- The owner said "yes" to option A of Q330 (2026-12-10): "While a check runs, the server sends a small "still running"
  signal every 30 s. "Hung" then means no signal for 180 s."
- The owner decided Q331 (2026-12-10): keep "Not run in this session" after a server restart.
- Some checks of the full level and the Blender export run up to 600 s with no progress message
  (`PAIR_TIMEOUT_SECONDS`, `BLENDER_EXPORT_TIMEOUT_SECONDS`). With ADR-3YWF alone, the dialog showed "hung" after
  180 s for such a check.
- A counter in the run keeps each message self-contained
  ([Client recovery and stable controls](../../current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls)).
  The client needs no new logic: it already starts the 180 s again at each change of the run.

## Consequences

- "Alive" means that the operating system still runs the process of the check. The server cannot see if that
  process is in a deadlock. A check whose process lives but does not move does not show "hung". The time limits of
  each package stop such a check (for example 600 s for one pair).
- "Hung" now shows when the server stops its refresh of the check but still sends its state, for example when the
  collector loop of `freemocap/app/app.py` blocks. A socket that stays silent for 3 s is a lost connection
  ([ADR-4N4H](4N4H-tiles-and-status-follow-the-connection-state-at-once.md)), so it shows "server stopped".
- The state of a running check changes each 30 s, also with no progress. That is one more state message each 30 s.

## Evidence

- `freemocap/tests/test_quick_check.py`
  `test_the_heartbeat_counts_up_while_the_check_process_lives_with_no_progress_and_stops_at_its_end`: a real child
  process with a period of 0.3 s. The heartbeat counts up with no new progress, at most once each period, and the run
  goes away at the end.
- `freemocap-ui/src/hooks/useCheckWatch.test.ts`: 10 minutes of beats each 30 s give no alarm; 180 s with no beat
  gives "hung"; the next beat clears it.
- `freemocap-ui/e2e/certification-check-watch.spec.ts`: the whole app in Chromium with the Playwright clock. Ten beats
  over 5 minutes give no line; then 180 s with no beat gives the hung line. It checks the two new lines.
- The golden message `message_app_state_golden.bin` holds `heartbeat: 3`. The transport validation keeps the field.
- `[NV]`: a real full-level check or Blender export that is silent for more than 180 s. No real run was made.

## Alternatives rejected

- A larger hung threshold (600 s or more). A hang then shows only after 10 minutes.
- A new message kind for the signal. A field of the current run is enough, and each message stays self-contained.
- A heartbeat thread in the process of the check. It also means only "the process runs", and it needs a new queue
  message.
