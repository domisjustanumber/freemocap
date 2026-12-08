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
