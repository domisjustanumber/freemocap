# WHQ3 — The recording list is read again when the state of the server changes

**Status:** absorbed into
[freemocap-ui/src/store/recording-list-listener.test.ts](../../src/store/recording-list-listener.test.ts), 2026-12-09
(the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner).

## Decision

The client must read the recording list again, with `fetchAllRecordings`, in three cases:

- a recording ends (`isRecording` goes from true to false while the connection is connected);
- the playback page opens;
- the connection to the server becomes connected. This covers a late server and a server restart.

The listener `recording-list-listener.ts` does the first and the third case. `PlaybackPage.tsx` does the second.

## Reason

The list was read once at app mount and by the refresh and import buttons. A new take did not show until a refresh.
A read that ran before the server answered left "No recordings found". The list must show the state of the current
server.

## Evidence

- Test: `src/store/recording-list-listener.test.ts` (connect, then start and end of a recording).

## Not verified

- [NV] A real Electron app with an installed server. Not run.
- [NV] The read when the playback page opens has no test.
