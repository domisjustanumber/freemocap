# 2X7F — The validation tools have one camera backend

**Status:** absorbed into [AGENTS.md#4-project-rules](../../AGENTS.md#4-project-rules),
[freemocap/AGENTS.md#module-rules](../../freemocap/AGENTS.md#module-rules), 2026-12-09 (the owner asked for the
clean-up of the decision logs; PR: pending). It was accepted on 2026-12-02 (owner: yes to "remove the dimension, and
keep the field with the fixed value `python`").

## Decision

1. **No dimension.** `freemocap/tools/hardware_validation` and `freemocap/tools/machine_benchmarks.py` have no
   camera backend dimension. They have no `--backend` option, no `change-backend` case and no Rust branch. A request
   to skellycam holds no `backend` item.
2. **Report field.** `workload.backend` of a report stays, with the fixed value `"python"`. The output of a run stays
   in `<output>/python/`.
3. **Manifest.** The matrix manifest has `schema_version` 2, because the fields of its cases changed.
4. **UI and server.** The UI has no backend selector. The server state and the client contract have no `backend`
   field.

## Reason

- The new skellycam has one camera backend. It has no Rust backend.
- A reader compares a new report with an old Python report. The field and the folder keep the two in the same
  place.

## Consequences

- `--backend` is an unknown argument of both tools. The example command of `benchmarks/README.md` no longer has it.
- An old report with `workload.backend` `"rust"` has no new report to compare with.

## Evidence

- On 2026-12-02 the tests of the changed tools gave 52 passed.

## Alternatives rejected

- **Remove the field.** A reader of old and new reports would then need a rule for the missing field.

## Not repeated

- Do not remove `skellycam_rust` from the package list of `provenance.py` as a part of this work. The list skips a
  package that is not installed.
