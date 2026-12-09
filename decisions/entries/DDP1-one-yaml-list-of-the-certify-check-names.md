# DDP1 — One YAML list of the certify check names, named by `certify_spec`, and a test that keeps it equal to the code

**Status:** absorbed into
[freemocap/tests/test_certify_checks_list.py](../../freemocap/tests/test_certify_checks_list.py),
2026-12-09 (absorb at landing; PR: pending). It was accepted on 2026-12-09 (owner).

## Decision

1. freemocap keeps one machine-readable list of all its certify check names:
   [`specs/certify-checks.yaml`](../../specs/certify-checks.yaml). The list has the form of
   skellycertify ADR-J96E
   ([permalink](https://github.com/domisjustanumber/skellycertify/blob/2874c9c79b78eae623d16f302e68fd7195ec6745/decisions/entries/J96E-one-form-for-the-list-of-check-names.md)):
   a block list under the top-level key `checks`, and `name` and `level` in each entry.
2. The key `certify_spec` of the table `[check_other_systems]` of `kit.toml` names the list.
3. The test [`test_certify_checks_list.py`](../../freemocap/tests/test_certify_checks_list.py) fails
   when the list and the checks of `freemocap/certification.py` differ, in either direction. It
   also checks the placeholder grammar, and that the module docstring names each check. Its
   docstring states each rule.
4. The test is in `freemocap/tests/`, not in `tools/tests/`, because it imports the product.

## Reason

- The owner chose one machine-readable list for each repository (answer A, 2026-12-09).
- skellycertify ADR-J96E asks each repository for a list of this form and for `certify_spec`.
- The module docstring did not name `build-identity`, `bundle-imports` and `install-facts`. A
  tool cannot read a list in prose exactly.

## Consequences

- skellycertify ADR-J96E names no path for the list of freemocap. `specs/certify-checks.yaml` is the
  default path of the kit tool `check_other_systems.py`.
- The wheel and the built app do not include the list. The product does not read it.
- The local copy of `tools/check_other_systems.py` stays in `skip` of `[sync]`. It still reads the
  check names from the docstring (`CERTIFY_SPEC` of `[values]`). The docstring stays complete.

## Alternatives rejected

- The list in the docstring only. A tool cannot read prose exactly, and the docstring missed three
  checks.
