# 3GQR — A take calibration binds to the live cameras by camera_key

**Status:** absorbed into
[freemocap/tests/test_video_source_assignment.py](../../tests/test_video_source_assignment.py),
[freemocap/tests/calibration/test_calibration_metadata.py](../../tests/calibration/test_calibration_metadata.py),
[freemocap/tests/calibration/test_calibration_camera_binding.py](../../tests/calibration/test_calibration_camera_binding.py),
2026-12-09 (the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner:
approved the repair).

## Decision

- `VideoGroupHelper.from_recording_path` (`freemocap/core/pipeline/posthoc/video_group_helper.py`) first reads
  the `cameras` of `recording_manifest.json`, when its format field (`skellyspecs` or the old
  `skellyfileformat`) is `recording_manifest`, as `_new_take_manifest` of the skellycam playback router does.
  The source ID is `camera_label`, the video is `video` (it must stay in the take folder), the order is
  `group_position`, and `VideoMetadata.camera_key` holds `camera_key`. Only `_load_take_cameras` reads the
  manifest, with a `shortcut:` comment until skellycam has a public reader.
- With no take manifest, the `videos` map applies. With neither, the full file names apply (imported videos).
- `CameraModel` (`freemocap/core/tasks/calibration/shared/camera_model.py`) has
  `camera_key: str | None = None`. `run_anipose_calibration` copies it from `VideoMetadata`.
- The calibration TOML (`freemocap/core/tasks/calibration/shared/calibration_toml.py`): a camera with a
  `camera_key` gets `name` = `id` = the `camera_label`, the keys `camera_key` and `camera_label`, and `index` =
  the `group_position`. A camera with no key gets the same table as before. The reader accepts both.
- `bind_calibration_to_live_cameras`
  (`freemocap/core/tasks/calibration/shared/calibration_camera_binding.py`) has a pass after the exact ID pass
  and before the index pass. When the calibration holds a `camera_key`, and the key of each live `camera_id` is
  a calibration `camera_key`, it binds by key. The kind is `exact`; the reason says "by camera_key".
- `live_camera_key(camera_id)` in the binding module is the one place in Core that gives the key of a live
  `camera_id`: `camera_id` + the first 12 hexadecimal characters of the SHA-256 of the UTF-8 `camera_id`. It is
  a copy of the rule of skellycam (`specs/recorder.md` 6.2), with a `shortcut:` comment until skellycam has a
  public function. A test compares it with the keys of the skellycam `Take` class.
- No migration. A calibration with file-name IDs stays unmatched. The user calibrates again.

## Reason

- A calibration from a take did not bind to the live cameras, so realtime ran 2D only.
- The take recorder writes no `videos` map (skellycam ADR-YNM2), and `VideoAssociations` reads only
  `*_info.json`. Thus the camera ID was the full file name, for example
  `2026-12-08_11-04-12_GMT-5.16252b.mkv`, with indexes 0, 1, 2. The TOML wrote it as `name` and `id`. Live IDs
  such as `1625`, `3b2d`, `3572` with OS indexes 0, 6, 7 failed the ID pass and the index pass.
- skellyspecs `recording-files/SPEC.md` section 15 (camera table keys, SFF-806 to SFF-808, SFF-815): `name` and
  `id` are the `camera_label`; the table holds `camera_key` and `camera_label`; `index` is the `group_position`;
  "A reader links a camera table to its camera by `camera_key`". `parts/parquet-descriptor.md` `CameraModel`
  also has `camera_key`.
- skellycam has no public key function and no public manifest reader (2026-12-08).

## Consequences

- The source IDs of a take are labels. `posthoc_matching.py` uses equal IDs as its initial assignment, then
  checks the geometry. A take and its take calibration now have equal labels, so the initial assignment exists.
  Before, file names of two takes were never equal. Runs of a take from before this change have file-name IDs,
  so `camera_group_name` gives them a different sensor group.
- The JSON of `CameraModel` has `camera_key`, also when it is null. The contract
  `packages/freemocap-client/contracts/openapi.json` shows it only after a refresh.
- Known limit: the key is `provisional` in skellycam. At step 5d it comes from the identity string of the
  operating system. A calibration with a provisional key then does not bind by key (the index pass can still
  bind). Not verified: the key of step 5d.
- `key_origin` is not in the TOML: the spec table does not have it, and the manifest does not hold it.
- Not changed: `controls_at_calibration` is not written, and the reader reads tables in key order, not `index`
  order (SFF-815).
- `current-work-plans/02-pipeline/identity-audit.md` tells this rule.

## Evidence

- Code facts before the change: `from_recording_path` and `_load_manifest_videos`;
  `run_posthoc_calibration_task` takes the IDs from the keys of `video_metadata`; `CameraToml.from_camera`;
  skellycam `take.py` `Take.__init__` and `folder_files.py` `manifest` and `capture_info`.
- Tests that fail before and pass after the change: `test_take_manifest_gives_camera_labels_keys_and_group_order`
  (`freemocap/tests/test_video_source_assignment.py`), `test_take_camera_table_holds_label_key_and_group_position`
  (`freemocap/tests/calibration/test_calibration_metadata.py`), and in
  `freemocap/tests/calibration/test_calibration_camera_binding.py`:
  `test_take_calibration_binds_live_ids_by_camera_key` (live indexes 0, 6, 7),
  `test_calibration_toml_without_keys_still_binds_by_index` and
  `test_live_camera_key_equals_the_key_that_a_skellycam_take_writes` (`1625` gives `16252b8ae4541022`).
- The live bind by key with real cameras: [NV] until a real camera run.

## Alternatives rejected

- A new match kind `key`: the UI, the transport and the TypeScript client know only `exact`, `index`,
  `geometry` and `unmatched`. A key match is an identity match.
- A migration of file-name calibrations: the owner does not want it.

## Open work

See [open-work.md](../open-work.md).
