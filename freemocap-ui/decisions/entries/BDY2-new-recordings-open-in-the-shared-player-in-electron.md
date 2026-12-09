# BDY2 — New recordings open in the shared player in Electron

**Status:** absorbed into [freemocap-ui/e2e/take-playback.spec.ts](../../e2e/take-playback.spec.ts),
[freemocap-ui/src/components/playback/tests/unit/take-route.test.ts](../../src/components/playback/tests/unit/take-route.test.ts),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner,
relayed by the coordinator).

## Decision

1. In Electron, a new recording (a skellycam take folder) opens in the shared player of the copy in `src/player/`.
   It opens in the present playback page, with the present controls bar, timeline, recording browser, grid, keys
   and 3D viewport. The copy does not change.
2. The page uses the shared player only when all of these conditions are true:
   - the take bridge of the preload exists (the app runs in Electron);
   - the selected source is `synchronized` (not the annotated videos);
   - the server host is local (`isLocalHost` of `serverUrls.getHost()`);
   - `openIfTake` of `src/components/playback/take-route.ts` opens the folder.

   In each other case the page uses the `<video>` player, with no change: older recordings, imported mp4 folders,
   the annotated source, a server that is not local, and a plain browser.
3. The page decides the route again at each change of the recording folder or of the conditions
   (`useTakeRoute` of `src/components/playback/useTakeController.ts`). An open that a newer change makes obsolete
   is closed and ignored. No earlier result and no saved error disables a control.
4. When a folder does not open as a take, the page shows the `<video>` player and a one-line note with the reason
   (i18n key `takeOpensInVideoPlayer`). A folder that is not a take gives no note.
5. The take handler of the Electron main process allows these folders: each folder below
   `<base data folder>/recordings`, and each folder that the user picks in the folder dialog of the running app
   (`selectDirectory` of `electron/main/api.ts` calls `recordPick`). The handler reads the recordings folder at
   each open, so a change of the base data folder applies. A folder outside both falls back to `<video>`.
6. `PlaybackPanes` of `src/components/playback/PlaybackPanes.tsx` mounts one pane: the video pane with
   `usePlaybackController`, or the take pane with `useTakeController`. Only one controller and one key handler
   are mounted at a time. `useTakeController` gives the same surface (`PlaybackSurface`) that the controls, the
   timeline, the status and the viewport read.
7. Frame k of the shared player is the freemocap frame index for a recording that freemocap made. skellycam writes
   one block for each row and pads each camera to the same row count. The server counts the same frames.
   `getRecordingTime` gives `timestamps_s[k]` of the leader timeline, with k from `player.state.frame` at each
   call.
8. The display rate of a take is the count of the changes of `player.state.frame` that a screen refresh sees, for
   each 500 ms of play. It shows "—" while the player does not play.
   Accepted limits: the buffer bar is empty for a take. The text that the tile draws
   zooms with the image. A tile can show the row one later than frame k, because the player selects the image by
   time. There are no overlays in the playback of a take.

## Reason

- The owner approved the port of the player of skellycam into the playback page, step 4 of
  [ADR-42TW](../../../decisions/entries/42TW-freemocap-ui-takes-the-skellycam-player-as-a-checked-copy.md).
- The conditions keep each case that the shared player cannot read, or cannot reach, on the `<video>` player. The
  take handler serves files only to the Electron window, and only from a local folder.
- A route that is decided at each change follows the stable controls rule of
  `current-work-plans/03-transport/message-protocol.md`.
- `player.state` is new at each tick of the clock. The `frame` event comes only each 200 ms. This is too slow for
  the 3D viewport.

## Evidence

- One real take of freemocap opens with `openIfTake`: 154 frames, 3 cameras, each `finished`. The server
  (`probe_video_files`, as `read_unprocessed_media` of `freemocap/api/http/playback/playback_router.py` uses it)
  counts 154 frames for each camera. This is one take on one system.
- `src/components/playback/tests/unit/take-route.test.ts`: a generated take opens, an mp4 folder is no take, a
  refused folder gives its reason.
- `e2e/take-playback.spec.ts` (Electron, generated takes, no server): the tiles draw; a seek and a step move the
  slider and the frame label; `getRecordingTime` is `timestamps_s[k]`; a folder outside the allowed folders falls
  back to `<video>` with the note, and the next take opens.

## Alternatives rejected

- One controller with two modes: two key handlers or two clocks could stay mounted.
- A note for each folder that is not a take: each older recording would show it.
- A route that keeps the last failure: a saved error must not change a control.

## Open work

See [open-work.md](../open-work.md).
