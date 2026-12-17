# Open work

This file holds the open work of the [decision log](README.md) of `freemocap/`. The open work for
two or more modules is in the root log: [root open work](../../decisions/open-work.md). Read the items that
apply to your task. Delete an item when its work is done. The PR that closes an item records the
result.

- **The camera key of a take** ([ADR-3GQR](entries/3GQR-a-take-calibration-binds-to-live-cameras-by-camera-key.md)).
  - At skellycam step 5d the `camera_key` comes from the identity string of the operating system, and
    `key_origin` is no longer `provisional`. A calibration with a provisional key then does not bind to a live
    camera by key. The user must calibrate again, or Core must also accept the provisional key. Not verified:
    the key of step 5d.
  - `live_camera_key` in `freemocap/core/tasks/calibration/shared/calibration_camera_binding.py` holds a copy of
    the key rule of skellycam. Replace it with the public function of skellycam when it exists.
  - `_load_take_cameras` in `freemocap/core/pipeline/posthoc/video_group_helper.py` reads the manifest JSON.
    Replace it with the public reader of skellycam when it exists.
  - The live bind by key with real cameras: [NV] until a real camera run.
- **Private data** ([ADR-0001](../../decisions/entries/0001-decision-log-agents-md-and-private-data.md)).
  `freemocap/api/http/blender/blender_router.py`: `ExportToBlenderRequest` uses `FREEMOCAP_TEST_DATA_PATH` as a
  real field default. The contract does not hold this request now. A later contract refresh can write a user-folder
  path from it. The user decides the default.
- **Migration to the new skellycam**
  ([ADR-7RFY](../../decisions/entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md)). Not done:
  - a recording with no processing leaves a `.processing.lock` file of 0 bytes in its folder (first run with real
    cameras, 2026-12-02);
  - the camera-only preview of `websocket_server.py` uses `ring_readers` of the group and pairs each camera by its
    newest frame. The host rule of skellycam will forbid it. It must attach its own readers
    ([ADR-0QFM](../../decisions/entries/0QFM-realtime-reads-by-group-frame-ring-generation-and-close-result.md));
  - the charuco recorder node keeps its observations by the group frame number. A take row does not have that
    number. It must keep them by camera and `source_frame_number`, which each ring read and each row of the timing
    file of a take have;
  - `stop_recording_all` gives the `RecordingInfo` of the start, until skellycam gives a typed stop result;
  - `test_pipeline_timing.py::test_maybe_flush_publishes_and_clears` failed one time in a full run and passed
    alone (a timing race of a queue);
  - a lapped read as a dropped frame
    ([ADR-RD7N](entries/RD7N-a-lapped-read-is-a-dropped-frame-in-the-realtime-camera-node.md)): `[NV]` in a real
    start with `trt-rtx`.
- **Annotated videos of a take in MKV** ([ADR-JN12](entries/JN12-annotated-take-videos-in-mjpeg-mkv.md)).
  - [NV] until a real processing run of a take: the MKV, its sidecar and the manifest items. skellyspecs SFT-742
    needs that run of the golden takes G3 and G4.
  - A take has no annotated MP4 now. The UI plays the annotated MKV only when the shared player of skellycam opens
    it. skellycam works on that player. `freemocap-ui` imports it as `@skellycam/player`. The processing
    graph of `freemocap-ui` (`stage-graph.ts`) still names the annotated videos `mp4`.
  - The Blender add-on loads only `.mp4` files (`parquet_scene.py` `videos` and `load_videos.py`). A take then gets
    no video planes in Blender. Ask the add-on to load the annotated MKV.
  - `AnnotationInput.ANNOTATED` stops for a take camera. When a path needs it, read the base frames from the
    annotated MKV by its sidecar.
  - freemocap imports `MkvFile`, `sidecar` and `folder_files` of skellycam `core/take_recorder`. They are not in its
    `__all__`. skellycam builds a public call later. Then use it.
  - The stages that use `recording_write_lock` take `.processing.lock` with no wait. A stage fails when it starts
    in the few milliseconds in which the annotation writes the manifest.
- **Structure, from the code review of this branch** (owner, 2026-12-15). Not done:
  - `certification.py`: a table of checks in place of the chain of `if` branches, then a split into
    `freemocap/system/certify/`. Build it after the switch to the package `certify` of
    [ADR-9KFC](../../decisions/entries/9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md), because both
    change the same files. Do not make a package `freemocap/certify/`: it hides the function `freemocap.certify`;
  - the realtime aggregator: move the frame requests and the drop state out of `_run`, next to `frame_rings.py`. It is
    part of the zero-copy work after the 2.0.0 release, which changes the same code. The probe of the ring must stay
    the last condition, because it copies a frame today;
  - the legacy tracker benchmark stays as it is. The owner says when it can go away.
- **A lost hand stays on the camera tiles** (owner, 2026-12-16: fix it later, and keep both drawings on the tiles, the
  detected points and the reprojected 3D skeleton). With a calibration, the orange points of the right hand can stay on
  the left hand when only the left hand is visible.
  - Probable cause, not proven: `_reproject_segment_origins` in
    `freemocap/core/pipeline/realtime/realtime_aggregator_node.py` also projects a segment that the server only keeps
    for `segment_retention_s` (0.3 s) after its last observation. upstream `development` does the same.
  - First step: in a live run, see if the orange marks are rings (the reprojection) or filled dots (the detections).
  - Then give NaN to each segment that is not observed in the frame. Risk: the reprojection flickers when the tracking
    of a part drops for a short time.
