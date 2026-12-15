# GXZ9 — The Playwright tests run in parallel, and the slow UI tests are lighter

**Status:** absorbed into [freemocap-ui/AGENTS.md#module-rules](../../AGENTS.md#module-rules),
[freemocap-ui/AGENTS.md#playwright-tests](../../AGENTS.md#playwright-tests), 2026-12-15 (PR: pending). It was accepted on
2026-12-15 (owner: the speed review of the UI tests, ranks 1 to 9 and 11; the worker count by measurement).

## Decision

1. **Parallel routine run.** `npm run e2e` builds `dist/` and runs `playwright.config.ts` with `workers: "50%"` (one
   worker for each two logical cores). `CI` keeps one worker. `npm run test:standard` and
   `playwright.standard.config.ts` (one worker) are removed.
2. **Reporter.** `list`, `html` with `open: "never"`, and `json` to `../.test-artifacts/e2e-results/results.json`. A
   failed run ends by itself.
3. **One worker group.** No spec calls `test.use({channel})`. The browser channel comes only from
   `FREEMOCAP_TEST_BROWSER_CHANNEL` in `playwright.config.ts`. The variable `PLAYWRIGHT_CHANNEL` of the specs is gone.
4. **Electron test windows paint.** With `MEDIA_TEST=1`, `tools/media-electron.ts` and `tools/take-electron.ts` show
   the window off-screen with `showInactive()`, and do not hide it.
5. **One app server for each worker.** The four specs that open the whole app from source
   (`certification-check-watch`, `certification-report-popup`, `auto-process-without-calibration`,
   `realtime-processing-control`) open a page on `appUrl()` of `e2e/fixtures/app-server.ts`: one Vite server for each
   worker process, with the cache folder `node_modules/.vite-e2e/worker-<parallel index>`. Each test has its own page.
6. **One Python process for each test.** `e2e/realtime-startup.spec.ts` validates the bodies of both detectors in one
   process.
7. **Tests in the runner that fits.** `e2e/jpeg-throughput.spec.ts` runs only with `npm run test:bench`
   (`playwright.bench.config.ts`). `e2e/ui-refactor-baseline.spec.ts` runs only with `npm run test:harness`. The
   reference transform test is `src/components/mocap-setup/reference-transform.test.ts`, which `npm run test` runs.
8. **Fake time in steps.** The long silences of `e2e/connection-loss.spec.ts` pass with `page.clock.fastForward(1000)`
   steps, not `runFor`.
9. **One bundle for each file.** `buildOnce` of `e2e/fixtures/bundle-once.ts` builds a bundle once in each worker for
   each set of options. Five multi-test specs use it.
10. **Player copy tests after a pull.** `npm run test:player` runs after each `tools/player_copy.py pull`, not in each
    routine run.

## Reason

- One worker took 172.9 s for the suite with its build. The parallel run takes 35.4 s, and each test still has its
  own page.
- A hidden Electron window paints no frames. Each click of Playwright then waits for a stable element. One
  `app-playback` test took 21.9 s hidden and 5.0 s shown.
- A worker option in a spec makes a second worker group. Its tests (with the long ones) started late.
- Six tests each started a cold Vite server of the whole app. Two of them shared one cache folder and raced: a test
  of the warm-up run failed with an empty app after "Re-optimizing dependencies".
- A benchmark with no assertion, a pure function test and a screen baseline test do not belong in the routine run.
  Each one still runs in a named command.
- `runFor` runs each timer and each animation frame. The watchdog needs only a tick each second. One long
  `fastForward` is a tick more than 2 s late, which the watchdog takes as a frozen page, so the steps are 1 s.

## Evidence

Machine: Windows 11, Intel i7-14700K (20 cores, 28 threads), 64 GB. Node 26.13.1, npm 10.9.2, Playwright 1.63.0, Vite
7.3.1, esbuild 0.27.4, Electron 45.3.4. Base `1c5d671a` (before); this branch (after). Each timed run had the machine
test lock alone. The script is [GXZ9_timed_run.sh](../scripts/GXZ9_timed_run.sh). All runs, the load and the spread:
[evidence/GXZ9-ui-test-timings.md](../evidence/GXZ9-ui-test-timings.md).

| Run | Before (s) | After (s) |
|---|---|---|
| Routine Playwright run with the build of `dist/`, 2 runs | 172.9 (171.5 to 174.2), 1 worker | 35.4 (35.0 to 35.7), 14 workers |
| Playwright with no build, 14 workers, 2 runs | 43.8 (43.7 to 43.9) | 26.8 (26.7 to 26.8) |
| Serial sum of the test times, 1 run | 157.2 | 101.5 |
| `npm test`, 1 run | 16.8 | 16.0 |

- Worker count, 2 runs each: 4 workers 37.5 s, 6 workers 29.5 s, 8 workers 28.1 s, `50%` (14) 27.5 s. Load 5.5 to
  9.3 %.
- Serial test time of each change: `app-playback` 40.8 s to 9.9 s, `take-playback` 4.8 s to 1.1 s, `connection-loss`
  8.5 s to 3.6 s, `realtime-startup` 8.4 s to 4.5 s, the whole-app spec files 16.8 s to 10.5 s, the `buildOnce` spec
  files 17.1 s to 14.6 s.
- Flake check: 3 runs with the config, 0 failures. The routine run no longer has `npm run test:player` (4.7 s).

## Alternatives rejected

- **`workers: 8`.** As fast as `50%` here (within 0.6 s), but it does not adapt to a smaller machine.
- **`click({force: true})` in `app-playback`.** It skips the checks that a person needs: visible, enabled and stable.
- **A JSON hand-off from `mocap-backend-contract` to pytest.** It makes an order dependency between two runners. The
  spec already starts one Python process.
- **A build of the app CSS in `tracker-modal-host`.** Not done: the spec reads the CSS of the production build, and
  `npm run e2e` builds it first.

## Not repeated

- Do not give the shared app server a cache folder in `test-results/`. Playwright empties that folder at the start of
  each run, so the cache is always cold.
- The slow clicks of `app-playback` were not slow work. Before you make a slow click faster, look for a hidden window.
