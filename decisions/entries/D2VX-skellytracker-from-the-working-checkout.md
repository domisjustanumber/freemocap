# D2VX — freemocap takes skellytracker from the working checkout

**Status:** superseded by [PBD4](PBD4-sibling-packages-from-their-github-branches.md), 2026-12-15 (PR: pending). It was absorbed into
[AGENTS.md#3-install-and-test](../../AGENTS.md#3-install-and-test) on 2026-12-09 (owner approved the absorb; PR:
pending). It was accepted on 2026-12-02 (owner).

## Decision

1. **Source.** freemocap takes skellytracker from the working checkout `../skellytracker`. `[tool.uv.sources]` of
   `pyproject.toml` names it as an editable path. No separate clone holds a pin.
2. **Clone.** freemocap does not use `../skellytracker-pin`. The skellytracker session deletes the clone after the
   owner confirms it.
3. **Branch.** The checkout is on the skellytracker branch `dom/sidecars-pipelines-jpegs`. The skellytracker session
   tells the freemocap session before the history of the checkout changes.
4. **Metadata.** The skellytracker line under `[tool.freemocap.workspace.sources]` of `pyproject.toml` names the
   fork of the owner and the branch `dom/sidecars-pipelines-jpegs` (owner, 2026-12-02).
5. **Check.** After skellytracker changes, the fast suite of freemocap must pass before a certify run and before a
   push of freemocap.

## Reason

- The owner wants one skellytracker folder. The pin clone was a second copy to move by hand at each skellytracker
  change.
- A git-URL source fails: an installed skellytracker holds no ONNX file, and its sidecars give no `url`.
- skellytracker has no SemVer version yet. The owner makes the version numbers.

## Consequences

- The working checkout can change under the tests of freemocap while the skellytracker session works. A test
  failure of freemocap can come from work in progress in skellytracker.
- CI cannot build this branch while the sources are local paths.

## Evidence

- On 2026-12-02, with skellytracker at `02c9c536`, the fast suite (`uv run pytest freemocap/tests -m "not e2e and
  not slow"`, pytest 8) gave 1827 passed, 1 failed and 20 skipped. The failure was
  `test_the_quick_level_runs_its_eight_checks_in_order_and_obeys_the_report_format`: the item `cpu_op_types` of
  `PipelineRun.models` is a tuple since skellytracker `a21082b3`, and the recording definition accepts JSON values
  only. `start_run` in `freemocap/core/pipeline/inference_service.py` now gives each tuple as a list. After this
  change, `test_start_check.py`, `test_pipeline_runs.py` and `test_inference_service.py` gave 63 passed.

## Alternatives rejected

- **The separate clone `../skellytracker-pin`.** It was the rule of X2KK until the owner chose the working checkout
  on 2026-12-02.
- **A git `rev` in `[tool.uv.sources]`.** See the reason.

## Not repeated

- A value that goes from `PipelineRun.models` into a record must be a JSON value. skellytracker states a tuple for
  `cpu_op_types`.
