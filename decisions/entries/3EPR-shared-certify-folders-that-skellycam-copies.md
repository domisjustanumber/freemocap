# 3EPR — Two shared certify folders that SkellyCam copies, with their import boundaries

**Status:** absorbed into [AGENTS.md#5-decision-log](../../AGENTS.md#5-decision-log),
[current-work-plans/02-pipeline/certification.md#shared-certify-folders](../../current-work-plans/02-pipeline/certification.md#shared-certify-folders),
[freemocap/AGENTS.md#module-rules](../../freemocap/AGENTS.md#module-rules),
[freemocap-ui/AGENTS.md#module-rules](../../freemocap-ui/AGENTS.md#module-rules),
[tools/tests/test_certify_app_boundary.py](../../tools/tests/test_certify_app_boundary.py),
[tools/tests/test_certify_app_ui_boundary.py](../../tools/tests/test_certify_app_ui_boundary.py), 2026-12-14 (PR:
pending). It was accepted on 2026-12-14 (owner, relayed by the coordinator; part 4 of the request of skellycam for
shared certify screens).

## Decision

1. The certify code that freemocap and SkellyCam share is in two folders. `freemocap/certify_app/` holds the server
   code: the check manager and its child job, the start check and the full benchmark runs, the lock rule, the crash
   record, the report store, the report file with its privacy rules, the relay hand-in and the routes of the start
   check, the full benchmark and the cancel. `freemocap-ui/src/certify-app/` holds the UI: the certification dialog,
   its sections, `report-markdown.ts` and the texts. SkellyCam has the same paths.
2. freemocap owns the original. SkellyCam pulls a copy, records the freemocap commit and checks a hash, as
   freemocap does for the player of skellycam
   ([ADR-42TW](42TW-freemocap-ui-takes-the-skellycam-player-as-a-checked-copy.md)). freemocap has no copy tool and
   no copy check.
3. This copy is the second exception to the rule "Do not import a file, a test or a tool from another
   repository". It is an exception in the rules of skellycam. The mirror entry of skellycam is to come.
4. A module of `freemocap/certify_app/` imports another module of the folder with a relative import, the standard
   library, `fastapi`, `pydantic`, `httpx`, `psutil` or `skellycam`. All else comes from the app values.
   `tools/tests/test_certify_app_boundary.py` checks this with `ast`.
5. A file of `freemocap-ui/src/certify-app/` imports another file of the folder, a shared style file of
   `tools/style_copy.py`, `react`, `react-dom` or `clsx`. `tools/tests/test_certify_app_ui_boundary.py` checks this
   with `boundary()` of `tools/style_copy.py`.
6. The app gives its values. On the server, the module `<root package>.certify_values` gives `certify_app()`, which
   returns a `CertifyApp` (`freemocap/certify_values.py` for freemocap). The values are the app name and display
   name, the data folder, the `app` block, the `host` block, the versions, the own identity and reason texts, the
   stores of other packages, the relay values, the plans, the jobs of each level, the check manager, the holds, the
   hung cameras, the reviewed rows, the platform key and the crash hook. In the UI, the provider of
   `context.tsx` gives `CertifyAppValues` (`freemocap-ui/src/components/certification/certify-app-values.tsx` for
   freemocap). `INTERFACE_VERSION` of `app.py` changes when `CertifyApp` or a public function of the folder changes.
7. The lock is an option of the app and an extra condition of the app (`lock_on_new_platform`, `lock_condition`).
   The default is on. The full benchmark gate does not use them.
8. The folder runs the job that the app gives. The path of the cancel stays `DELETE /certify/quick_check`.
9. The folder defines the shared state dataclasses (`state.py`) and a plain-dict encoding (`to_plain`). Their field
   names and types are the same as the fields of freemocap's `CertificationSnapshot`. The wire shape of freemocap
   does not change.
10. The UI texts are one object, `certifyTexts(appName)`, in English only.
11. The tests of the folders stay in freemocap, outside the folders: `freemocap/tests/` and
    `freemocap-ui/src/certify-app-tests/`. They also run each folder with the values of a second app that is not
    freemocap (`freemocap/tests/test_certify_app_second_app.py`, `freemocap-ui/src/certify-app-tests/test-apps.tsx`).
12. The parts of freemocap only stay outside the folders: the EP and GPU parts of the check manager and the jobs of
    its packages (`freemocap/system/certify/checks.py`), the build identity (`freemocap/system/certify/build_identity.py`),
    the quick check of one EP on one GPU (`freemocap/api/http/certify/ep_check_router.py`), its own checks
    (`freemocap/certification.py`) and its EP texts.

## Reason

- SkellyCam needs the same certify screens and server code (request of skellycam, part 4). One original and a
  checked copy keep the two apps equal.
- A pull by the receiver keeps each session in its own repository, and freemocap does not wait for skellycam.
- The boundary checks make the copy work in SkellyCam with no other file of freemocap.

## Alternatives rejected

- freemocap pushes the copy with `tools/style_copy.py`: it writes into the working tree of the skellycam checkout,
  and its check blocks freemocap until skellycam takes the change.
- A shared Python or npm package: a publication step that the owner does not want now.
- The tests in the copied folders: skellycam-ui runs its tests with `node --experimental-strip-types`, which cannot
  run the `.tsx` tests.
