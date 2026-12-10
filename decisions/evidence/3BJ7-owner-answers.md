# 3BJ7 — The words of the owner

The request and the answers of the owner for
[ADR-3BJ7](../entries/3BJ7-a-failed-camera-is-a-yellow-warning-when-another-camera-passed.md), relayed by the
coordinator on 2026-12-10.

The owner wrote this request (2026-12-10): "on the report summary, use colour coding on the report, and change the
wording to be clearer on pass vs fail: no failure = pass (green) / with a failure = fail (red) / new state: warning
(yellow). Camera models failing tests should be flagged to the user as a warning rather than a fail most of the time. A
camera failing is only a fail for the whole test if: a) The system as a whole has never been seen before b) The failing
camera is also the only camera on the system. In all other scenarios, this is just a warning to the user that one
specific camera is not compatible. The camera must be named, and the reason why it is not compatible given. The Quick
test is still a pass."

The owner answered these questions (2026-12-10):

- Q306: the colours and the words apply to the Status column of the check table in the Certification dialog and to the
  summary in the "View report" pop-up. The words are "Pass" (green), "Warning" (yellow) and "Fail" (red), with the
  reason after the word. The pop-up keeps the exact text of the file and adds only colour.
- Q307: "FreeMoCap - the camera failed and is not useable, so that is correct. The part we're fixing here is how we
  present that to the user - the quick test passed, just a camera isn't going to work for us." The report files keep
  the camera `fail`. skellycertify and skellycam do not change.
- Q308 C: rule (a), "the system was never seen before", is not built now.
- Q309: the failed camera stays usable in FreeMoCap. The warning is only in the Certification dialog.
- Q310: the rule is only for cameras. Other items keep their texts.
- Q311: each reason code of skellycam that a person sees has a short plain text.
- Q312: skellycam shows "Fail" only when no camera passed. It shows "Warning" when at least one camera passed and at
  least one camera failed or is partial. A system with no camera keeps its behaviour.
- Q313: a `partial` camera is also a warning, with its reason.
- Q314, on the table of texts: "ok we need to parse this list down: not built should never be shown to the user, it's
  just skipped. I don't believe over-budget is a thing any more? same-model isn't a failure or a warning, its just a skip
  so the user doesn't need to be told. no-mjpg-mode is only valid if the camera ALSO has no raw formats at 720p30fps or
  higher no-native-jpeg is not a failure or a warning to the user, it's just a note for freemocap team to know about
  that camera model the recording folder is on a FAT disk that cannot store files >2GB no-frame no frames from the
  camera no-sequence not a warning or a fail I think - we have other ways to get the frame count no-quick-sync not a
  warning or a fail, just information to the freemocap team no-auto-focus not a warning or a fail, just information to
  the freemocap team auto-off-as-found not a warning or a fail, just information to the freemocap team
  focus-not-settable - not a warning or a fail, just information to the freemocap team if the camera does not have auto
  focus. If it does, and we can't set it, then it's a warning to the user. focus-before-unknown not a warning or a fail,
  just information to the freemocap team". The other texts are approved as written.
- Q315: the yellow is `--color-warning-text` (#f3c490).
- Q316: when every camera is partial or skipped and no check failed, skellycam shows "Warning" with the reason of each
  camera.
- Q317: the full benchmark table also uses the words and the colours.
- Q318: a real skellycam "Fail" names each camera with its text, not the raw check name.
