# TPG7 — An open connection with no message for 15 s is a lost server

**Status:** absorbed into
[current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls](../../current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls),
[freemocap-ui/src/services/server/server-helpers/silence-watchdog.test.ts](../../freemocap-ui/src/services/server/server-helpers/silence-watchdog.test.ts),
[freemocap-ui/e2e/connection-loss.spec.ts](../../freemocap-ui/e2e/connection-loss.spec.ts),
2026-12-14 (PR: pending). It was accepted on 2026-12-14 (owner, Q19). Supersedes
[ADR-4N4H](4N4H-tiles-and-status-follow-the-connection-state-at-once.md).

## Decision

The owner answered "yes" (Q19) to the question if the limit of the silence watchdog goes from 3 s to 15 s.

1. An open socket that gets no message for 15 s is a lost server. `SILENCE_LIMIT_MS` in `silence-watchdog.ts` holds the
   limit. The check each 1 s stays.
2. These rules of [ADR-4N4H](4N4H-tiles-and-status-follow-the-connection-state-at-once.md) stay. The heading
   [Client recovery and stable controls](../../current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls)
   states them: a closed socket clears the tiles and the status at once; a silent socket is closed, clears the same state
   and connects again; a frozen page does not count its own freeze; the next messages restore the state.

## Reason

While the server loaded the models for the first 2D run, it sent nothing for 6.5 s and 9.5 s. The app dropped a good
connection two times. 15 s is more than the longest measured silence.

## Consequences

- A server that hangs with an open socket shows as lost after 15 to 16 s, not after 3 to 4 s. A server that stops closes
  its socket, so it still shows at once.
- A model load that blocks the server for more than 15 s still drops the connection. The messages then restore the state.

## Evidence

- One run of the app on Windows 11, 2026-12-14: gaps of 6.5 s and 9.5 s with no message, and two lost connections. It is
  one run on one system. A slower system can give a longer gap `[NV]`.
- `freemocap-ui/e2e/connection-loss.spec.ts` keeps the connection for 10 s with no message. With the old limit this step
  fails.

## Alternatives rejected

- No silence limit. A socket can stay open after its server hangs, so the old fault would come back.
