# 46B4 — The suites of skellyspecs run in the tests with one pin

**Status:** proposed, 2026-12-23 (the user approved the direction; an agent chose the details). It
carries out skellyspecs ADR-GWF3, which is also proposed.

## Decision

1. `[tool.skellyspecs]` of `pyproject.toml` holds the default commit of skellyspecs that the tests use,
   the list of the suites that run, and the versions of the certify report and of the template file.
2. `freemocap/tests/test_skellyspecs.py` runs the suite `certify-reports` on `certify-templates.toml`,
   and on two reports of `certify("quick")` with stand-ins, through `freemocap/tests/skellyspecs_adapter.py`.
   It replaces the workflow `certify-templates.yml`.
3. It also runs the golden part of SFT-742 of the suite `recording-files` on `AnnotatedTakeVideo`. An
   annotated sidecar now has `format_version` `2.0.0-alpha.1`, and no `format_prerelease`.
4. The check `build-identity` of the certify report has no `reason`. Format 5.3 keeps the codes
   `no-commit`, `modified-tree`, `tree-not-checked` and `dependency-modified` for `evidence.reasons`. The check
   still gives them in `numbers.evidence_reasons`.
5. The workflow `file-formats.yml` runs the suites on each push. It and `test.yml` get the pinned commit
   before the tests. When this step fails, the job fails.

## Reason

- Each repository that implements a spec now runs the same tests in the same way.

## Consequences

- Each push installs the full environment on Linux, about 3 minutes, where the old workflow installed nothing.
- `file-formats.yml` did not run on GitHub before its first push.

## Evidence

The two suites ran on freemocap with skellyspecs `5112d65a`, Windows, Python 3.13.18: `certify-reports` 2 pass,
`recording-files` 4 pass and 1 skip (the full SFT-742 needs a posthoc run).

## Open work

- The processing info JSON and the Parquet descriptor have the integer `schema_version` 1, not `format_version`
  and `writer`. The declaration of `recording-files` in `pyproject.toml` is for the annotated sidecars only. A
  move of these files also changes the readers of the recording status, of playback and of the Blender add-on.
- The exports and the calibration TOML have no shared test of a writer.
