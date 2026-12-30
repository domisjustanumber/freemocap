# 9WQ2 — The import of a DeepLabCut project

**Status:** accepted, 2026-12-28 (user). [C6WN](C6WN-plugins-bring-models-of-the-user-in.md) supersedes items 1 to 3. SkellyTracker's [5M3Z](https://github.com/freemocap/skellytracker/tree/development/decisions/entries)
has the other half: the converter, its folder and the files of an import.

## Decision

1. **The place.** The import is in the window "Tracking downloads" of [K3WD](K3WD-one-window-for-the-tracking-downloads.md). It gives
   a model and a pipeline of the user, and the pipeline is in the same menu as each other pipeline.
2. **The questions.** The window asks for the folder and a name. It asks for the training run and the picture size only when the
   project does not tell them. The server knows if a name exists: it refuses such an import with
   the status 412 and says what a replace changes. The window then asks the user.
3. **The converter** is a download of the first import, and not a part of the installer.
4. **The points.** A pipeline of a DeepLabCut project has the detector type `dlc`, so FreeMoCap does with its points what it does with
   those of the legacy DLC detector: 2D, 3D from two or more calibrated cameras, and the position and rotation of a rigid object from a
   geometry file. A geometry file belongs to one project, so another pipeline removes the choice. No step for a human body runs. The points and their connections come from the pipeline, and a recording keeps them.
5. **The legacy DLC detector stays** until the legacy tracker goes.

## Reason

- Each project has its own points, so no pipeline of FreeMoCap can track them.
- One detector type gives one path through the processing. A second type would copy each of its rules.

## Consequences

- The confidence threshold becomes 0.4 with such a pipeline, as the legacy DLC detector has it, and 0.5 when the user leaves it.
- After such a pipeline, the legacy tracker starts with RTMPose, because its DLC detector needs its own model file.
- A recording can start from its saved 2D points only while its pipeline is on the computer.
- "3D reconstruction" and "Rigid object geometry" are in the code two times until the legacy detector goes.
