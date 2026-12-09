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
- **The page of the active recording has no "Pipeline" row**
  ([ADR-77EQ](../../decisions/entries/77EQ-rtmpose-pipeline-choice-and-the-quick-check-runs-default.md)).
  `RealtimePipelineConfigTree.tsx`, which `MocapPanel` in `ActiveRecordingPage.tsx` uses, is the older realtime
  settings tree. It does not show the "Pipeline" row of `DetectorSettingRows`. The owner decided to leave it (Q145).
- **Per-check rows in the start-check table.** The table has one row for each package. A row for each check needs
  the server to send the name and state of each check in the `certification` snapshot.
- **The tile of a take can show the row one later than frame k**
  ([ADR-BDY2](entries/BDY2-new-recordings-open-in-the-shared-player-in-electron.md)). The shared player selects the
  image by time, so the image and the frame label of the controls can differ by one row. Solve it in skellycam before
  overlays come into the playback of a take.
- **A later privileged scheme of freemocap needs an export from skellycam**
  ([ADR-BDY2](entries/BDY2-new-recordings-open-in-the-shared-player-in-electron.md)). Electron registers privileged
  schemes only one time. `registerTakeScheme` of the copy registers the take scheme. A freemocap scheme must go in
  the same call, so skellycam must export the scheme entry or accept more entries.
- **Remove the codec copy of the image field** ([ADR-783D](entries/783D-live-preview-draws-through-the-shared-tile.md)).
  `cbor-codec.ts` of `@freemocap/client` copies the `image` bytes of each frame. The tile reads views, so the copy
  has no consumer that needs it now. The removal needs its own decision.
- **Overlays in the playback of a take** ([ADR-783D](entries/783D-live-preview-draws-through-the-shared-tile.md)).
  The live preview draws its overlays in the draw callback of the tile. The playback of a take can use the same
  renderer with `drawData` and `row`. It waits for the row item above.
- **The live preview in a plain browser over `http` from another host**
  ([ADR-783D](entries/783D-live-preview-draws-through-the-shared-tile.md)). `ImageDecoder` exists only in a secure
  context, so such a page shows no camera images. Decide if this case must work.
- **Check the live preview with real cameras** ([ADR-783D](entries/783D-live-preview-draws-through-the-shared-tile.md)).
  Not verified `[NV]`: one camera, several cameras, a turned camera, the toggles, a resize, a server restart, and a
  start and stop of real-time processing.
