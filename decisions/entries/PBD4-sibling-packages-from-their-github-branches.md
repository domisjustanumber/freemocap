# PBD4 — freemocap takes its sibling packages from their GitHub branches, pinned by uv.lock

**Status:** absorbed into [AGENTS.md#3-install-and-test](../../AGENTS.md#3-install-and-test),
[current-work-plans/02-pipeline/certification.md#levels-and-run-order](../../current-work-plans/02-pipeline/certification.md#levels-and-run-order),
2026-12-15 (absorb at landing; PR: pending). It was accepted on 2026-12-15 (owner).

## Decision

This entry supersedes [ADR-D2VX](D2VX-skellytracker-from-the-working-checkout.md). It also changes item 1 of
[ADR-7RFY](7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) (the skellycam source).

1. **Source.** `[tool.uv.sources]` of `pyproject.toml` names a git source for each sibling package:
   - skellycam: `domisjustanumber/skellycam`, branch `dom/native-jpeg`;
   - skellytracker: `domisjustanumber/skellytracker`, branch `dom/sidecars-pipelines-jpegs`;
   - skellyforge: `domisjustanumber/skellyforge`, branch `dom/deps_bump_and_certify`;
   - skelly_synchronize: `domisjustanumber/skellysync`, branch `dom/deps-bump`;
   - freemocap_blender_addon: `domisjustanumber/freemocap_blender_addon`, branch `dom/mkv-videos`;
   - skellylogs: `domisjustanumber/skellylogs`, branch `dom/deps_bump_and_certify`;
   - skellypings: `freemocap/skellypings`, its default branch.
   `freemocap-stream` stays the editable path `packages/freemocap-stream`.
2. **Pin.** `uv.lock` pins each git source to one commit. A new commit of a sibling reaches freemocap only after it
   is on GitHub and `uv lock --upgrade-package <name>` moves the lock.
3. **One clone.** A new system needs only the freemocap clone: `uv sync --group dev` installs each sibling from
   GitHub.
4. **History.** A sibling session does not rewrite the history of the branch that freemocap names, because the lock
   names its commits.
5. **Local work.** To try a sibling change before its push, a session points that one source at its local checkout
   and does not commit that change.

These rules of ADR-D2VX stay: no separate pin clone (item 2), the skellytracker line of
`[tool.freemocap.workspace.sources]` (item 4), and the fast suite after a skellytracker change (item 5,
[AGENTS.md#3-install-and-test](../../AGENTS.md#3-install-and-test)).

## Reason

- The owner wants to run an end-to-end test on another system from one clone and one `uv sync` (2026-12-15).
- The reason of ADR-D2VX against a git source does not hold now. skellytracker gives a download source for each
  model file, and freemocap downloads the model files of the pipeline choice after the user accepts
  ([ADR-4YW3](4YW3-model-file-download-from-the-pipeline-row.md)).
- A lock that names commits makes each install the same. The editable path took each change of a sibling checkout at
  once, also work in progress.

## Consequences

- A sibling change takes two more steps before freemocap sees it: a push and a lock update.
- A certify report of an install from GitHub reads no git state of the siblings: they are not editable checkouts.
- `tools/checkout_ci_dependencies.py` clones nothing, because no source outside this checkout is editable.

## Evidence

- On 2026-12-15, with uv 0.13.7, in a clean worktree of `dom/sidecars-pipelines-jpegs`: `uv lock` with these
  sources resolved 146 packages, and each sibling locked to the commit of its local checkout. `uv sync --group dev`
  into a new environment installed each package, and `import skellycam, skellytracker, skellyforge,
  skelly_synchronize, skellylogs, freemocap` worked.
- `[NV]`: the download of the model files on a system that has none. The end-to-end run on the other system gives the
  result.

## Alternatives rejected

- **The editable sibling checkouts (ADR-D2VX).** A new system needs each sibling clone on the right branch.
- **A git `rev` per source.** `uv.lock` already pins the commit, and a branch name tells which work it follows.
