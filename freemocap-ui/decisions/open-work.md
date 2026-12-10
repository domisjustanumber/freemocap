# Open work

This file holds the open work of the [decision log](README.md) of `freemocap-ui/`. The open work for
two or more modules is in the root log: [root open work](../../decisions/open-work.md). Read the items that
apply to your task. Delete an item when its work is done. The PR that closes an item records the
result.

- **Texts and figures of the coordinator in the Certification dialog.** They are built, and the owner has not
  confirmed them ([ADR-JDH9](entries/JDH9-certification-dialog-layout-and-owner-texts.md)):
  - "Nothing to share right now.", "Shared as issue #N", "Already shared as issue #N", "Not shared: ... Use the issue
    form.", "Not shared yet: ...", "Could not record that the report was shared:";
  - "Your results appear here when the checks are done.";
  - the sentence above the report footer: "Submit report(s) sends this report to the FreeMoCap team as a public
    issue on GitHub." or "Save file and open issue form saves this report and opens the GitHub form to attach it
    to.";
  - the footer labels "Do not send and open FreeMoCap" (the owner wrote "Do no send"; read as "not") and "Send
    report(s) and open FreeMoCap" (plural by the Submit rule), and "Sending..." also on the button of the first
    dialog;
  - "Sent!" for 1.5 s;
  - the describing sub-title when the start check is not required; a send without a prior view; "Continue" also when
    the dialog opens again later in the same server session; the dialog anchored 10vh from the top.
- **The timing words of the pipeline metrics window**
  ([ADR-WX6N](entries/WX6N-pipeline-metrics-window-tabs-and-timing-words.md)). "timing of N frame(s) still arriving",
  "<kind> timing reports <frames> frame(s) behind" and the tooltip "This is about the timing display only. No camera
  frame is dropped. The dropped-frame count is in the server log." are a proposal of the coordinator. The owner has
  not confirmed them.
- **"Moving or still" on the charuco line** ([ADR-6GRW](entries/6GRW-charuco-line-on-a-live-tile.md)). The owner
  asked as a bonus that the charuco line of a live tile tells if the board is moving or still. It is not built. Find
  first if Tracker or the aggregator already decides it; the UI must not make its own rule.
- **Check the charuco line with a real board** ([ADR-6GRW](entries/6GRW-charuco-line-on-a-live-tile.md)). Not
  verified `[NV]`: the line in the real app.
- **Per-check rows in the start-check table.** The table has one row for each package. A row for each check needs
  the server to send the name and state of each check in the `certification` snapshot.
- **The tile of a take can show the row one later than frame k**
  ([ADR-BDY2](entries/BDY2-new-recordings-open-in-the-shared-player-in-electron.md),
  [ADR-QCY3](entries/QCY3-take-playback-draws-the-tracked-2d-points-of-the-selected-run.md)). The shared player
  selects the image by time, so the image, with its tracked points, can be one row later than the frame label and the
  3D viewport. skellycam ADR-JHK0 is accepted and not built. Take it into the copy when it lands.
- **A later privileged scheme of freemocap needs an export from skellycam**
  ([ADR-BDY2](entries/BDY2-new-recordings-open-in-the-shared-player-in-electron.md)). Electron registers privileged
  schemes only one time. `registerTakeScheme` of the copy registers the take scheme. A freemocap scheme must go in
  the same call, so skellycam must export the scheme entry or accept more entries.
- **Remove the codec copy of the image field** ([ADR-PKC9](entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md)).
  `cbor-codec.ts` of `@freemocap/client` copies the `image` bytes of each frame. The tile reads views, so the copy
  has no consumer that needs it now. The removal needs its own decision.
- **Suspected fault: the 3D view can show frame k-1 at frame k** ([ADR-QCY3](entries/QCY3-take-playback-draws-the-tracked-2d-points-of-the-selected-run.md)). Found by reading only, not
  verified by a run. `getRecordingTime` (`src/components/playback/useTakeController.ts`) gives the capture time of
  camera 0 at frame k. The 3D data carries the mean time of the cameras, and `sampleAtTime` of
  `packages/freemocap-client/src/recording/playback-data.ts` picks the last sample at or before that time. When camera
  0 captures before the mean, the 3D view picks frame k-1. Do not repair it without a decision.
- **Check the tracked points of a take in the real app** ([ADR-QCY3](entries/QCY3-take-playback-draws-the-tracked-2d-points-of-the-selected-run.md)). Not verified `[NV]`: the overlay
  in the real app, and a turned take (none exists).
- **The live preview in a plain browser over `http` from another host**
  ([ADR-PKC9](entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md)). `ImageDecoder` exists only in a secure
  context, so such a page shows no camera images. Decide if this case must work.
- **Check the live preview with real cameras** ([ADR-PKC9](entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md)).
  Verified on 2026-12-09 with three cameras on Windows 11: the statistics line, the "Cam N" label, a resize, and a
  start and stop of real-time processing. Not verified `[NV]`: one camera, a turned camera, the toggles and a server
  restart.
- **Check the realtime control and the inclusion icons with real cameras**
  ([ADR-M6VA](entries/M6VA-the-realtime-control-shows-the-start-state-of-the-server.md),
  [ADR-XAK5](entries/XAK5-realtime-inclusion-of-a-camera-follows-its-tick.md)). Verified on 2026-12-09 with three
  cameras on Windows 11: the states through a start and a stop, a click on "Failed", and an untick and a tick of a
  camera. Not verified `[NV]`: a TensorRT engine build, a start that fails by itself, and a refused start
  ([ADR-G19V](../../decisions/entries/G19V-a-refused-realtime-start-is-a-failed-start-task.md)).
- **The stop text of a camera change is a red error toast**
  ([ADR-C1H1](../../decisions/entries/C1H1-a-stop-that-a-camera-change-caused-is-not-a-failure.md)). The control
  shows the neutral "Stopped: the cameras changed", but the banner shows the stop text in the error style. Decide if
  it must be neutral too. Not verified `[NV]`: the neutral state with real cameras.
- **A stop shows green "Running" for about 0.5 s before "Off"**
  ([ADR-M6VA](entries/M6VA-the-realtime-control-shows-the-start-state-of-the-server.md)). Seen on 2026-12-09.
- **Check the auto-launch and the recording list in the real app**
  ([ADR-P9YK](entries/P9YK-auto-launch-asks-the-port-first.md),
  [ADR-WHQ3](entries/WHQ3-recording-list-is-read-again-on-new-server-state.md)). Not verified `[NV]`: a real Electron
  app with an installed server. The read of the recording list when the playback page opens has no test.
- **The "Cam" label of a take tile** ([ADR-PKC9](entries/PKC9-live-preview-texts-anchored-to-the-camera-view.md)).
  The player copy makes "Camera <index> · <name>". Take the skellycam change into the copy when it lands.
- **One player for all files** ([module rules](../AGENTS.md#module-rules)). The `<video>` player stays for the
  older recordings and the imported mp4 files. To use one player for all files, the player of skellycam must read
  the older files. This work depends on the legacy reader of skellycam.
- **The macOS baselines of the harness are stale**
  ([ADR-4BG5](entries/4BG5-one-harness-baseline-set-for-each-system.md)). The `darwin` set of `e2e/visual-baselines/`
  is from 2026-11-03 and older code. Not verified `[NV]`. The harness cannot pass on macOS until a Mac makes the set
  again. There is no `linux` set.
- **The camera rows** ([ADR-R5WP](../../decisions/entries/R5WP-camera-rows-follow-the-skellycam-ui.md)). The UI does
  not close all cameras and connect again when skellycam leaves cameras out (`cameras_left_out`, more than 4 new
  cameras), as the UI of skellycam does. A tick sends nothing when the auto-apply switch is off, and the UI of
  skellycam always sends.
- **Check the lock of the processing inputs in the real app**
  ([ADR-M90X](entries/M90X-lock-processing-inputs-while-the-take-is-in-use.md)). Not verified `[NV]`: the lock and
  the unlock with a real run of a take. The Process click that the server refuses gives an unhandled rejection in the
  page (`launchProcessing` of `mocap-setup-modal.tsx` rethrows it). Not repaired.
