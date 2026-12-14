# FG5E — Agents do the UI checks, close the Blender windows of their runs and state the frame copy count

**Status:** absorbed into [AGENTS.md#3-install-and-test](../../AGENTS.md#3-install-and-test), [AGENTS.md#4-project-rules](../../AGENTS.md#4-project-rules), [freemocap-ui/AGENTS.md#module-rules](../../freemocap-ui/AGENTS.md#module-rules), 2026-12-14
(PR: pending). It was accepted on 2026-12-14 (owner).

## Decision

The owner asked for rules in this repository for three working habits:

1. **UI checks.** An agent drives the UI with Playwright before it asks the user for a check.
2. **Blender windows.** An agent closes the Blender windows that its test runs open. It never closes a window of the
   user.
3. **Frame copies.** An agent states the number of frame payload copies at the start of each design or review of code
   that moves camera frames.

## Reason

- The rules were only in the local memory of one agent. A fresh clone did not have them.
- A Blender window that stays open locks the recording folder.
- Frame payloads are large and the pipeline is realtime. The owner wants no frame copies (2026-12-02).

## Evidence

- `auto_open_blend_file` in `freemocap/core/tasks/mocap/mocap_task_config.py` has the default `True`.
- `prepare` in `freemocap/tools/datasets/preparation.py` closes its own Blender window by default. The rule is for the
  other runs.
