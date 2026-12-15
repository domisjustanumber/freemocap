# ENY6 — Test isolation of the certification work

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#tests](../../current-work-plans/02-pipeline/certification.md#tests),
[freemocap/tests/conftest.py](../../freemocap/tests/conftest.py), 2026-12-15 (PR: pending). It was accepted on
2026-12-15 (owner: items 2 to 5, with the guard of item 4, and no item 6;
[ADR-4MF1](4MF1-owner-answers-to-the-certification-questions.md) item 8). It was proposed on 2026-11-21 (backfilled
from the [certification checkpoint](../../current-work-plans/02-pipeline/ep-certification-integration.md); the owner
confirmed item 1).

## Decision

1. **No relay.** `freemocap/tests/conftest.py` sets `FREEMOCAP_CERTIFY_RELAY_URL` to empty for each test. A test
   that sends uses a fake relay on `127.0.0.1`. Each non-local connection and each POST that does not go to the fake
   raises ([ADR-5XXN](5XXN-hand-in-relay-and-test-mode.md) item 10).
2. **Scratch stores.** `freemocap/tests/conftest.py` points the EP store, the EP cache, the base data folder and
   `FREEMOCAP_TEST_MEDIA_DIR` at temporary folders for the whole run. A test must not write the real stores or the
   real test media folder.
3. **No download.** In the fast suite the real `catalog.download` raises, unless the test replaces it or
   `requests.get`. A test that reaches the full level of freemocap gives the child a stand-in for `certify`. No test
   runs the real full level of skellytracker.
4. **No hardware change.** No test installs or removes an EP pack. The tests replace `install()` and `remove()` of
   skellytracker with stand-ins. In the fast suite, the autouse fixture `no_real_ep_pack_change` of
   `freemocap/tests/conftest.py` makes the lowest real calls of skellytracker that change the system raise, unless
   the test replaces them or a call above them: `windows_ml._ensure_ready`, `windows_ml._remove_appx`,
   `installer._install_pack` and `installer._trash`. Tests marked `e2e` or `slow` are exempt, as for item 3.
5. **No real camera.** The realtime quick check uses the stand-in camera group. No test opens a real camera.

## Reason

- A test that writes the EP store of the dev system changes the pairs that the app offers.
- One test once ran the real full level and downloaded the sample archive two times before it was replaced.
- A test send files a real public issue.
- A guard that raises finds a test that forgets its stand-in. A rule in a text only does not.

## Alternatives rejected

- **Guard `eps.install` and `eps.remove`.** The tests replace these calls, and one test runs the real `install()` of
  skellytracker with only `windows_ml.install` replaced. A guard at the lowest real call keeps these tests.

## Open work

[open-work.md](../open-work.md)
