# 4N4H — The live tiles and the connection status follow the connection state at once

**Status:** absorbed into
[current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls](../../current-work-plans/03-transport/message-protocol.md#client-recovery-and-stable-controls),
[freemocap-ui/src/services/server/server-helpers/silence-watchdog.test.ts](../../freemocap-ui/src/services/server/server-helpers/silence-watchdog.test.ts),
[freemocap-ui/e2e/connection-loss.spec.ts](../../freemocap-ui/e2e/connection-loss.spec.ts),
2026-12-10 (PR: pending). It was accepted on 2026-12-10 (owner, Q335).

## Decision

The owner answered "yes" (Q335) to "Fix it so that the tiles and the status follow the connection state at once: no
frames, and "Disconnected"".

1. **Closed socket.** When the socket closes, `WebSocketConnection` goes to `RECONNECTING`. `ServerContextProvider.tsx`
   now clears its state in `RECONNECTING` too, as in `DISCONNECTED` and `FAILED`: the camera list (the tiles unmount),
   the connected flag, the held models and cameras, and `serverDisconnected`. It does not wait for the reconnect
   delay (5 s).
2. **Silent socket.** The server sends `progress` to each connection every 0.5 s. An open socket that gets no message
   for 3 s is a lost server. The provider checks each 1 s (`silence-watchdog.ts`). It then calls
   `transport.disconnect()`, which clears the same state, and `transport.connect()` when a connection is requested.
3. **Frozen page.** When a check comes more than 2 s after the previous check, the page was frozen or throttled. That
   check starts the wait again, because the messages of the page wait in its queue.
4. **Reconnect.** The next messages restore the state with no page refresh. No new server message is added.

## Reason

A real run (2026-12-09, fault F5) showed "Connected (3 cams)" and the last frames for 30 s or more after the server
went away. The UI must show only what the server reports now.

- The status and the tiles came from the socket state. A socket can stay open after its server stops, for example
  with a blocked event loop or a hung shutdown. Then no close event comes, and the client heartbeat (`ping` each 30 s)
  does not check for an answer.
- After a close, the status changed at once, but the tiles kept the last frame until `DISCONNECTED`, 5 s later.

3 s is 6 periods of `progress`. It is far below the 30 s of the fault, and it is more than a short stall of the server.

## Consequences

- A server whose event loop stalls for more than 3 s shows as disconnected, and the client connects again. The
  messages then restore the state.
- The client now depends on the 0.5 s period of `_posthoc_progress_sender` (`websocket_server.py`). A longer period
  needs a new limit.
- With auto-connect on, the status shows "Connecting" while the client tries again, not "Disconnected". The text of
  the status did not change.

## Evidence

- `freemocap-ui/e2e/connection-loss.spec.ts` fails without the change of `ServerContextProvider.tsx`: after
  `RECONNECTING` the probe showed "Not connected (3)", not "Not connected (0)".
- Code facts: `scheduleReconnect` in `packages/freemocap-client/src/transport/websocket-connection.ts` sets
  `RECONNECTING` and sets `DISCONNECTED` only after `reconnectDelay`. `_posthoc_progress_sender` sleeps 0.5 s.

## Alternatives rejected

- A watchdog in `WebSocketConnection` of `packages/freemocap-client`. The UI uses the built `dist` of the package,
  and the provider already owns the clear. A change in the package needs its own build and tests.
- A server heartbeat. The `progress` messages already give a regular period. A certify heartbeat is a separate task
  (Q330).
