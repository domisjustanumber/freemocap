# K3WD — One window for the tracking downloads

**Status:** accepted, 2026-12-27 (user). SkellyTracker's [7QKD](https://github.com/freemocap/skellytracker/tree/development/decisions/entries)
has the other half: the list, the licenses and the rules of a removal.

## Decision

1. **One folder.** The execution providers, the model files and the pipelines of the user are in `downloads/` of the data folder,
   one folder for each kind. They move with the "Data folder" setting. Files in the folders from before this decision are not moved.
2. **The files of an installer.** An offline installer puts its files in `tracking_files/` beside the program of the server. That
   folder is read only, goes first, and nothing in the window removes from it.
3. **The window.** "Tracking downloads" shows each pipeline, model and execution provider with its size, its state and its
   licenses. It opens on the pipelines. A pipeline brings and takes its models, and a model that another pipeline uses stays.
   Single model files go under "Models".
4. **When a removal waits.** The server refuses a removal while tracking or a download runs.
5. **A file of the user** goes to the recycle bin of the system, and only when the user removes that file. "Delete all downloads"
   never touches one.
6. **A start needs one precision.** A download gets each precision of a pipeline, but a start needs only the one that runs.
7. **Online repositories.** The user can add own Hugging Face repositories, label one as experimental, and stop each online check.
   The repositories of FreeMoCap do not show in that list and cannot change.

## Reason

- The files were in four folders, with no list, no sizes and no removal. One precision of one pipeline is hundreds of megabytes.
- The data folder is the folder that the user knows and can put on another disk.
- Windows cannot delete a file that a process has open, and a run that starts again needs its files.
- The license of the training data is not the license of the model, and what it permits is not settled. The window shows both and
  gives no legal advice.

## Alternatives rejected

- **A folder of the system for program data.** The user does not find it, and it is on the system disk.
- **Copy the files of an installer to the data folder at the first start.** They would use the disk two times.
