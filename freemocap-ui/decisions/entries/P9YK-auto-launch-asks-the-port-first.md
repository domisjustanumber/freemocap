# P9YK — The auto-launch of the server asks the port first

**Status:** absorbed into
[freemocap-ui/src/components/control-panels/server-connection/server-answers.test.ts](../../src/components/control-panels/server-connection/server-answers.test.ts),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08
(owner).

## Decision

Before the auto-launch starts the server, it must send one `GET /health` to `serverHost:serverPort` with a timeout of 1 s.
If the request answers OK, the auto-launch must not start a server. It must leave its fired flag unset, so a later
need can launch.
If the request fails or times out, the auto-launch starts the server as before.
The check reads the present state at the time of the launch. The auto-launch must not store its result and must not
gate on a failed connection.
The fired flag of the auto-launch is one flag for the app, not one flag for each panel.

## Reason

`serverRunning` means only that Electron owns a child process. `isConnected` is true only when the WebSocket is
connected. Nothing asked if a server already answered on the port.

## Evidence

- In a real run, the launch fired 10 ms before the WebSocket reached CONNECTED. The launched server then stopped the
  server that already ran.
- `SidePanelContent.tsx` keeps the expanded panel mounted (hidden) and mounts a second `ServerConnectionStatus` in
  `CollapsedToolbar`. With a collapsed sidebar, two hook instances each had a fired flag.
- Test: `server-answers.test.ts` (answer, no answer, timeout).

## Not verified

- [NV] A real Electron app with an installed server. Not run.
