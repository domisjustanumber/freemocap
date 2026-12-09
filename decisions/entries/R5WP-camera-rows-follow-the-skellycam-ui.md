# R5WP — The camera rows follow the UI of skellycam

**Status:** absorbed into
[freemocap-ui/src/store/slices/cameras/camera-control-requests.test.ts](../../freemocap-ui/src/store/slices/cameras/camera-control-requests.test.ts),
[freemocap/tests/test_realtime_lifecycle.py](../../freemocap/tests/test_realtime_lifecycle.py), 2026-12-09 (the owner
asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-02 (owner: yes to the questions
"show them as skellycam does, in the row of the camera", "show the texts of the server as they come" and "the four
fixed sentences in the English file only").

## Decision

1. **Place.** A failure or a warning of a camera shows in the row of that camera in the camera list, as in the UI of
   skellycam. It does not show in the error banner.
2. **Source.** The source is the `status` of the camera in the state that the server sends (`state`, `failure`,
   `warnings`). The message goes when the state changes. The answer of an apply request sets the failure until the
   next state arrives.
3. **Failure.** A camera with the state `failed` or `dead` reads "Failed: <stage>: <reason>" in the warning colour,
   with a retry line that names the button of freemocap ("Connect Cameras" or "Update Settings").
4. **Warning.** The kinds `add_light` and `exposure_search_failed` show as a chip. The text of the server is the
   tooltip. Each other kind shows the text of the server as a line.
5. **Texts.** The UI shows the texts of the server as they come, in English. The fixed sentences are in
   `freemocap-ui/src/i18n/locales/en-english.json` only. Each other language shows them in English.
6. **Untick.** Each apply request names each camera of the open group that is not ticked with
   `use_this_camera: false`. A tick or an untick while a group is open sends the request, when the auto-apply switch
   is on. The check box is disabled during a recording.
7. **Retry.** Only an action of the user (Connect Cameras, Update Settings) sends `retry_camera_ids` for the ticked
   cameras that failed. An automatic request sends none.
8. **Virtual camera.** A camera that skellycam marks `virtual` is never ticked. Its check box is disabled, its row is
   grey with a "virtual" chip, and its settings do not open.
9. **Stop of realtime processing.** When the rings of the camera group change, the state of the realtime pipeline
   holds the text "Real-time processing stopped because a camera was opened or closed. Start real-time processing
   again." The UI shows it in the banner and the status line of realtime processing. The label of the control does
   not change.

## Reason

- A message in the row names its camera. A warning does not look like a failure. A message from the state goes
  when its cause goes, and it is there again after a reconnect.
- A user who knows skellycam finds the same thing in the same place.
- skellycam leaves a camera that a request does not name as it is (skellycam `specs/windows-capture.md` 8.3). So an
  untick must name the camera. A camera that failed opens again only by `retry_camera_ids`.
- The first run with real cameras, on 2026-12-02, showed three faults: the first connect was refused with 422
  because the UI ticked the virtual cameras; an untick left the camera open; and realtime processing stopped with
  no text.

## Consequences

- A request that opens or closes a camera waits up to 15 s for its answer, not 3 s.
- The admission of camera starts ([ADR-FG8V](FG8V-busy-rule-and-admission-lock.md)) covers the untick request, so an
  untick is refused while a quick check runs.
- The text of a pipeline that ended with an error ("<node> exited with code N") now shows in the realtime banner.
- Open work: [open-work.md](../open-work.md).

## Evidence

- On 2026-12-02: `npx tsc --noEmit` in `freemocap-ui` gave 0 errors. `npm test` in `freemocap-ui` gave 246 passed
  and 1 skipped, then 10 and 46 passed. `npm test` in `packages/freemocap-client` gave 148 passed. The fast suite
  (pytest 8) gave 1826 passed and 20 skipped. No run with real cameras has shown the new rows.

## Alternatives rejected

- **The error banner only.** The text is not at its camera, a warning looks like an error, and the text stays until
  the user closes it.
- **A translated sentence for each warning kind.** It is work for all texts of both apps together, not for this
  change.

## Not repeated

- Do not keep a failure in the client after the state of the server no longer has it.
- An untick and a tick of a camera that failed do not open it again.
