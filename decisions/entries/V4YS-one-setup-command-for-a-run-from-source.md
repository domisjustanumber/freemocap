# V4YS — One setup command installs FreeMoCap from one clone

**Status:** superseded by [92CS](92CS-the-setup-command-installs-no-execution-provider.md), 2026-12-17 (PR: pending; was absorbed into
[tools/setup_from_source.py](../../tools/setup_from_source.py), 2026-12-16; accepted 2026-12-16 (owner)).

## Decision

1. **The command.** After one clone, `uv run --locked python tools/setup_from_source.py` installs all that
   FreeMoCap needs. `uv run --locked` first installs the Python packages of `uv.lock`
   ([ADR-PBD4](PBD4-sibling-packages-from-their-github-branches.md)).
2. **What it adds.**
   1. The skellycam folder next to the clone, at the commit that `uv.lock` pins. The UI links its shared packages from
      that folder ([ADR-9KFC](9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md)).
   2. `npm ci` in `freemocap-ui`.
   3. The recommended execution provider, with `skellytracker-eps install --recommended --yes`.
3. **No model file.** The app offers the model files at its first start.
4. **The work of a person is safe.** The command stops when the skellycam folder is on a branch, holds changes or is
   not a git clone. It never changes such a folder.
5. **Again.** A second run brings each part to the state of the clone. A reviewer runs it after each `git pull`.

## Reason

- The UI links source packages of skellycam by a path, so `uv sync` alone does not give a UI that starts.
- The execution providers of NVIDIA have no install button in the app.

## Alternatives rejected

- **A git submodule.** Each developer already has a skellycam checkout next to this one, on a branch.
- **The whole install in the app.** The UI cannot start before its own packages are there.

## Open work

None.
