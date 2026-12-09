# JN12 — Annotated videos of a take are written as JPEG frames in MKV

**Status:** absorbed into
[freemocap/tests/test_annotated_take_video.py](../../tests/test_annotated_take_video.py),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (user, through the freemocap session; the removal of the
earlier MP4 in item 1 and items 5, 7 and 8 are readings of the agent).

## Decision

The owner said: "Annotated recordings must also be saved to the new format (jpegs in mkv)."
The agent asked: "keep writing both formats until the player can open the MKV, then stop the MP4?" The owner
answered: "no, both will land at the same time (skellycam is currently working on the player)".
freemocap writes the annotated video of each take camera in the form of skellyspecs ADR-4WBW
([permalink](https://github.com/domisjustanumber/skellyspecs/blob/95ffbfb78fdc7885a75d342d85e86c6904d4435d/recording-files/decisions/entries/4WBW-annotated-videos-in-mjpeg-mkv.md))
and of section 18.2 of the skellyspecs recording-files `SPEC.md`
([permalink](https://github.com/domisjustanumber/skellyspecs/blob/95ffbfb78fdc7885a75d342d85e86c6904d4435d/recording-files/SPEC.md#182-annotated-videos)).

1. **Only the MKV for a take.** When the source video is a take camera file (a `.mkv` with a sidecar whose first
   line is `# skellyspecs=video_timing`), `AnnotationVideoOutput` in `core/pipeline/posthoc/annotation_output.py`
   writes only `annotated_videos/<rec>.<camera_label>.annotated.mkv` and `<rec>.<camera_label>.annotated.csv`.
   After the publish, it removes the `<video file name>.annotated.mp4` of the same camera and run that an earlier
   build wrote. Another source, for example an imported video, gets the H.264 MP4 as before. For run N other than
   0, the files are in `annotated_videos/run-<N>/` and have `.run-<N>` before the suffix (`run_output_path`).
2. **Blocks.** Block k of the MKV is camera block k, at the container time of position k. The block holds the
   camera JPEG bytes unchanged when the run did not process position k or when its row is `missing`. Each other
   block is the drawn frame, encoded by `cv2.imencode` at quality 90.
3. **Sidecar.** The sidecar is a copy of the camera sidecar. Only `format_version`, `format_prerelease`,
   `writer`, `byte_offset`, `byte_size` and `crc32` change. A row with no camera block keeps empty byte fields.
   freemocap writes `format_version` `2.0`, `format_prerelease` `1` and the writer `freemocap <version>`.
4. **Partial files.** The writer writes `.<name>.partial.csv` and `.<name>.partial.mkv`, where `<name>` is the
   final name with no suffix. It renames the sidecar first and the video second. A stopped write removes both
   partial files. skellyspecs ADR-SD6Q
   ([permalink](https://github.com/domisjustanumber/skellyspecs/blob/95ffbfb78fdc7885a75d342d85e86c6904d4435d/recording-files/decisions/entries/SD6Q-partial-names-of-annotated-videos.md))
   settles this form of the name.
5. **Manifest.** After the renames, freemocap adds or replaces one `files` item for each file: role
   `annotated_video`, owner `freemocap` and the SHA-256 of the file. It keeps `cameras` and the items of each other
   owner, sorts `files` by `path` and sets `writer`. It holds `.processing.lock` for this write and waits up to
   30 s for the lock, because other freemocap stages hold the lock while they save.
6. **Reuse.** `core/pipeline/posthoc/annotated_take_video.py` uses `MkvFile`, `sidecar` and `folder_files` of
   skellycam `core/take_recorder`. It does not copy them.
7. **Readers.** `discover_video_paths` in `core/playback/media_selection.py` and the annotated stage of
   `system/recording_status/recording_status.py` list the `.annotated.mkv`. The MKV has no `VideoDerivation` tag.
   `annotated_video_derivation` gives its source: the `video` of the manifest camera with the `camera_label` of its
   sidecar, with one frame for each block. The playback manifest and the bundle use it for the camera timeline.
8. **Annotated input.** `AnnotationInput.ANNOTATED` draws on an annotated MP4. For a take camera it stops with a
   `ValueError`. No production path selects this mode.

## Reason

- The owner asked for the new format. skellyspecs ADR-4WBW gives the form.
- The MKV and the player that opens it land at the same time. So the MP4 stops for a take now.
- An MP4 of an earlier build would show as a second, old annotated video of the camera.
- `MkvFile` writes the header at open, so it cannot take a source tag. The sidecar and the manifest name the camera.
- A camera block that the run did not draw on keeps its bytes. This keeps the 1:1 position rule of SFF-850.
- SFF-723 requires the `files` items.
- The recording graph and the calibration video node both use `AnnotationVideoOutput`.

## Evidence

- skellycam `MkvFile` (`skellycam/core/take_recorder/mkv.py`) and the offset rule of `CameraTakeWriter._write`
  and `_finish_files` (`skellycam/core/take_recorder/camera_writer.py`), at skellycam
  33162c1eb5ad24916075983f4eea903d173610a9 (local, not pushed on 2026-12-09).
- `freemocap/tests/test_annotated_take_video.py` writes synthetic takes (no camera, no server). It checks the names
  for run 0 and run 2, the block order and container times, the unchanged camera bytes, the sidecar fields and
  CRCs, the IJG quality 90 tables, the rename order, the manifest items, and items 1, 7 and 8.
- [NV] A real processing run of a take with annotated videos.
- [NV] skellyspecs SFT-742. It is external and `not_run_here()` in skellyspecs. Its input is a freemocap
  processing of the golden takes G3 and G4, which needs a full processing run.
- [NV] UI playback of the MKV. It needs the skellycam player.

## Alternatives rejected

- **Write both formats until the player opens the MKV.** The owner said no.
- **Read the annotated input from the MKV.** More code, and no production path selects the mode.
- **Copy the MKV and sidecar code of skellycam.** freemocap can import it.
- **Find the block offsets by a walk of the MKV after the close.** It costs a second read of the file. The
  skellycam rule gives the offsets during the write.
- **Take `.processing.lock` with no wait.** Annotation and the save can run together, so the annotation would fail.

## Open work

[open-work.md](../open-work.md)
