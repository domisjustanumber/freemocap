# V99Y — FreeMoCap takes the certify code of SkellyCam

**Status:** absorbed into [AGENTS.md#5-decision-log](../../AGENTS.md#5-decision-log),
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
[current-work-plans/02-pipeline/certification.md#shared-certify-folders](../../current-work-plans/02-pipeline/certification.md#shared-certify-folders),
[freemocap/AGENTS.md#module-rules](../../freemocap/AGENTS.md#module-rules),
[freemocap-ui/AGENTS.md#module-rules](../../freemocap-ui/AGENTS.md#module-rules), 2026-12-16 (PR: pending). It was
accepted on 2026-12-16 (owner, the plan of the switch, decided from 2026-12-14 to 2026-12-16; item 4 of
[ADR-9KFC](9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md)). Supersedes
[ADR-3EPR](3EPR-shared-certify-folders-that-skellycam-copies.md).

## Decision

1. **Owner (changes items 1, 2 and 3 of ADR-3EPR).** SkellyCam owns the shared certify code: the Python folder
   `skellycam.certify_app` and the npm source package `@skellycam/certify`. freemocap deletes `freemocap/certify_app/`
   and `freemocap-ui/src/certify-app/`, and holds no copy. A change of the shared code goes to `../skellycam` first.
   No repository holds a copied folder of another repository.
2. **Link (changes item 5 of ADR-3EPR).** freemocap-ui links `@skellycam/certify` with a `file:` entry in
   `devDependencies`, as the other packages of ADR-9KFC. The app imports only the names that `index.ts` of the package
   exports. The import boundary of the shared code is a rule of SkellyCam. The two boundary tests of freemocap go.
   The five re-export files `src/components/ui-components/{ButtonSm,Callout,Checkbox,Modal,SubactionHeader}.ts` go.
3. **Values (changes item 6 of ADR-3EPR).** `freemocap/__init__.py` sets `SKELLYCAM_CERTIFY_VALUES` to
   `freemocap.certify_values`. `current()` of SkellyCam reads that module, also in a spawn child. A test checks the
   values in the process and in a spawn child. `certify-app-values.tsx` keeps the type check of the wire types.
4. **Tests (changes item 11 of ADR-3EPR).** SkellyCam holds the tests of the shared code. freemocap deletes each of
   its tests that SkellyCam has, after a check of the test names. freemocap keeps the tests of its values, routes,
   app, EP checks and benchmarks, and the browser tests of the dialog in the app.
5. **Reporting switch.** The package shows the reporting options only when `certification.reporting_enabled` is
   `true`. With `false`, with no field or with no state, the dialog has no reports section and no full benchmark, the
   footer is only "Continue" when the app is not locked, and the UI sends no request to the `hand_in` and
   `full_benchmark` routes. Before, the dialog of freemocap did not read the value and always showed these parts.
6. **Kept rules.** Items 4 (the values give all else), 7 (the lock), 8 (the jobs and the cancel), 9 (the shared state),
   10 (the texts) and 12 (the parts of freemocap) of ADR-3EPR stay. They are in
   [certification.md#shared-certify-folders](../../current-work-plans/02-pipeline/certification.md#shared-certify-folders),
   with the paths of SkellyCam.

## Reason

- Item 4 of ADR-9KFC moves the certify code to SkellyCam. One original with no copy keeps the two apps equal with no
  copy step.
- SkellyCam already has the tests of the shared code (SkellyCam `specs/shared-packages.md` 5.4 and 5.5), so two copies
  of each test would run.

## Consequences

- A clone of freemocap alone does not hold the certify code. It needs the `../skellycam` checkout, as for the other
  packages.
- A new name that freemocap needs from the package waits for SkellyCam.

## Alternatives rejected

- **A deep import of a package file.** The export list of the package is its public surface (ADR-9KFC).
- **Keep the tests of the shared code in freemocap too.** Each test would run twice, and the copies would drift.
