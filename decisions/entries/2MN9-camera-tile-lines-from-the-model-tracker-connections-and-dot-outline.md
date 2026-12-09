# 2MN9 — Camera tile lines from the model tracker connections, and dot outline

**Status:** absorbed into
[freemocap/tests/test_detector_streaming.py](../../freemocap/tests/test_detector_streaming.py),
[freemocap-ui/src/services/server/transport/frame-resolution.test.ts](../../freemocap-ui/src/services/server/transport/frame-resolution.test.ts),
[freemocap-ui/src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts](../../freemocap-ui/src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner:
approved the fix of the tester report, and chose no second copy of the connection list on the wire).

## Decision

1. **No new wire data.** The server sends no `connection_groups` for a body tracker. A tracked hand keeps its
   groups. Each frame message already holds `ModelDefinition.tracker_connections` (skellytracker
   `detector_connections`) for each tracked skeleton.
2. **Lines from the same frame.** `FrameResolver.resolve` of `freemocap-client` sets `connections` of an
   `OVERLAY_2D` detection overlay to `tracker_connections` of the model of its tracker in the same frame. The
   client keeps no state from an earlier message. The overlay of a detector with no model has no `connections`.
3. **Draw.** `SkeletonOverlayRenderer` draws the `connections` of a detection layer when the layer has no connection
   groups. It draws a pair only when the layer has both names. A line takes the style of its end points by name
   (face, hand, left, right), as before the merge.
4. **Dot outline.** The renderer draws each detection dot with a fill in `pointColor` and a 2 px outline in
   `pointStroke`, as before the merge. The radii do not change.

## Reason

- A tester compared upstream `development` before (`18901a2f`) and after (`beae8973`) the merge of the sfn26 branch.
  After the merge, the camera tile showed dots and no lines for a body detector. With one camera there are no
  reprojection lines, so only points showed. The dots also had no outline.
- `compose_frame_message` puts `models=self.models` in each frame, and the models are the same skeletons as the
  tracker observations. Skeleton fitting does not change the models. Thus each message that carries a detection
  overlay also carries the model with its `tracker_connections`, also with one camera and no calibration.
- A second copy in `connection_groups` cost 4598 bytes (`rtmpose`) to 7668 bytes (`mediapipe`) in each frame.
- The decoder reuses the `models` of a message when the content does not change. Thus `connections` keeps its
  identity, and the renderer keeps its prepared indices with no rebuild of the pair list.

## Consequences

- The message size does not change: `message_composer.py` is the same as before this fix.
- A layer with no connection groups now uses the style of its points by name for its lines. This gives back the
  left and right colours of the lines.

## Evidence

- `freemocap/tests/test_detector_streaming.py::test_every_selectable_detector_serializes_points_and_person_boxes`:
  for each human detector and for 1, 3 and 4 cameras with no calibration, the body tracker has no
  `connection_groups`, and the model in the same message has non-empty `tracker_connections` whose names are all in
  the `OVERLAY_2D` channel.
- `freemocap-ui/src/services/server/transport/frame-resolution.test.ts`: the detection overlay takes the
  `tracker_connections` array of its model in the same frame, with the same identity.
- `freemocap-ui/src/services/server/server-helpers/image-overlay/skeleton-overlay.test.ts`: a body detection layer
  draws the line of a pair whose names are in the layer, skips a pair with a missing name, keeps the radii 4 and 1,
  and draws an outline after each dot fill.

## Alternatives rejected

- **Send `connection_groups` for each tracker.** This sends the list two times in each frame (see Reason).
- **Read the model from an earlier message in the client.** Each message must stay independently interpretable.
