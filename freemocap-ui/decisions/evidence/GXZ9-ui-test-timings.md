# GXZ9 — Timings of the UI test suites

The measurements of [ADR-GXZ9](../entries/GXZ9-parallel-playwright-run-and-lighter-ui-tests.md), 2026-12-15.

## Conditions

- Windows 11, Intel i7-14700K (20 cores: 8 P and 12 E, 28 threads), 64 GB.
- Node 26.13.1, npm 10.9.2, Playwright 1.63.0 (Chromium of Playwright), Vite 7.3.1, esbuild 0.27.4, Electron 45.3.4.
  Python of the repository environment for the specs that start Python (`FREEMOCAP_TEST_PYTHON`, `FREEMOCAP_PYTHON`).
- freemocap: "before" is `1c5d671a`; "after" is the branch of this entry. The checkout was a git worktree whose
  `node_modules` folders are junctions to the main checkout.
- Load: the mean CPU load of 5 one-second samples just before the run (typeperf). Another session (skellycam) shares
  the machine. Each timed run held the exclusive machine test lock, so no other test run was active. The flake runs
  held a shared slot.
- Wall: the wall time of the npm or npx process, with the build and the start-up.
- Each Playwright run leaves out `e2e/example.spec.ts` with `--grep-invert "owned backend"`, before and after: it starts
  the real server (`hardware_validation ui-idle`).

## Commands

Each through [GXZ9_timed_run.sh](../scripts/GXZ9_timed_run.sh), in `freemocap-ui/` (the client package tests in
`packages/freemocap-client/`). The raw output is not kept in git.

- Unit: `npm test`. Player copy: `npm run test:player`. Electron main: `node --test "electron/main/**/*.test.cjs"`.
  Client package: `npm test`.
- Before, serial: `npm run test:standard` (it builds `dist/` with `vite build --mode=test`, then runs one worker).
- After, routine: `npm run e2e` (it builds `dist/` with `vite build --mode=test`, then runs `50%` workers).
- Playwright with no build, both trees: `npx playwright test` (before: the default `50%`, with the html reporter
  replaced by `--reporter=list`; after: the config).
- After, serial: `npx playwright test --workers=1`.

## Suites

| Run | Tree | Workers | Load (%) | Wall (s) | Result |
|---|---|---|---|---|---|
| `npm test` | before | - | 7.2 | 16.8 | 315 passed, 1 skipped; 10 passed; 56 passed |
| `test:player` | before | - | 8.6 | 4.7 | 84 passed, 2 skipped |
| Electron main | before | - | 7.2 | 0.2 | 13 passed |
| Client package | before | - | 7.9 | 4.1 | 155 passed |
| `test:standard` 1 | before | 1 | 8.6 | 174.2 | 119 passed, 1 skipped |
| `test:standard` 2 | before | 1 | 8.4 | 171.5 | 119 passed, 1 skipped |
| `playwright test` 1 | before | 14 | 7.9 | 43.9 | 120 passed, 1 skipped |
| `playwright test` 2 | before | 14 | 8.8 | 43.7 | 120 passed, 1 skipped |
| `npm test` | after | - | 8.7 | 16.0 | 317 passed, 1 skipped; 10 passed; 56 passed |
| Electron main | after | - | 6.3 | 0.2 | 13 passed |
| Client package | after | - | 9.0 | 4.0 | 155 passed |
| `npm run e2e` 1 | after | 14 | 7.4 | 35.0 | 116 passed, 1 skipped |
| `npm run e2e` 2 | after | 14 | 7.6 | 35.7 | 116 passed, 1 skipped |
| `playwright test` 1 | after | 14 | 9.0 | 26.7 | 116 passed, 1 skipped |
| `playwright test` 2 | after | 14 | 6.8 | 26.8 | 116 passed, 1 skipped |
| `playwright test --workers=1` | after | 1 | 8.7 | 108.5 | 116 passed, 1 skipped |

Routine Playwright run: before `test:standard` mean 172.9 s (171.5 to 174.2 s); after `npm run e2e` mean 35.4 s (35.0
to 35.7 s). Playwright with no build: before 43.8 s (43.7 to 43.9 s), after 26.8 s (26.7 to 26.8 s). The serial run
with no build: 108.5 s after; the serial sum of the test times was 157.2 s before and 101.5 s after. The build of
`dist/` is 9.2 s of each `test:standard` and `npm run e2e` run.

The "passed" count of Playwright includes the one expected failure of `e2e/network-guard.spec.ts`. The skip is the
real-recording test of `e2e/parquet-playback.spec.ts` (`FREEMOCAP_PLAYBACK_PARQUET`). The counts: 121 Playwright tests
before; 117 after. Two tests moved to `npm test` (316 to 318 node tests), `jpeg-throughput` moved to
`npm run test:bench` (1 passed, 3.8 s, shared slot) and `ui-refactor-baseline` runs only in `npm run test:harness`
(`test:standard` already left it out).

## Worker count

After tree, `npx playwright test --workers=<N>`, exclusive lock, 2 runs for each count, in the order 4, 6, 8, 50 %,
then again.

| Workers | Load (%) | Wall (s) | Mean (s) |
|---|---|---|---|
| 4 | 5.5, 5.7 | 38.9, 36.0 | 37.5 |
| 6 | 9.1, 8.6 | 29.7, 29.3 | 29.5 |
| 8 | 6.5, 6.0 | 28.2, 28.0 | 28.1 |
| 50 % (14) | 9.3, 6.2 | 28.4, 26.6 | 27.5 |

From 8 workers up, the two `app-playback` tests (11 to 13 s each in a parallel run) set the wall time.

## Each change, serial test time

The test time of each spec in `test:standard` 1 (before) and in the serial after run, from the list reporter.

| Change | Specs | Before (s) | After (s) |
|---|---|---|---|
| Electron window off-screen, not hidden | `app-playback` (2 tests), `take-playback` | 40.8, 4.8 | 9.9, 1.1 |
| Silences in `fastForward` steps | `connection-loss` | 8.5 | 3.6 |
| One Python process | `realtime-startup` | 8.4 | 4.5 |
| One app server for each worker | the 4 whole-app spec files (all their tests) | 16.8 | 10.5 |
| One bundle for each file | the 5 spec files of `buildOnce` | 17.1 | 14.6 |
| Moved out of the routine run | `jpeg-throughput`, `reference-transform` | 2.4 | 0 |

Before the change, `app-playback` alone in a serial run took 21.9 s for each test with the hidden window, and 5.0 to
5.1 s with the window shown off-screen (shared slot, load not sampled). The one worker group shows in the run order:
the two `app-playback` tests were tests 85 and 86 of 121 in a parallel run before, and tests 11 and 12 of 117 after.
Its own effect on the wall time is not measured alone.

## Flake check

3 runs of `npx playwright test` with the config (14 workers), shared slot: 28.0 s (load 7.8 %), 26.7 s (7.2 %),
26.6 s (6.5 %). Each run: 116 passed, 1 skipped, 0 failed. All other after runs above also passed.

Before the change, one shared warm-up run at 99.6 % load (other sessions ran tests) failed
`certification-check-watch.spec.ts` "a double click sends one start": the app did not render in 60 s, after "Re-optimizing
dependencies because vite config has changed" in the shared Vite cache.

## Sensitivity of the connection-loss test

With `SILENCE_LIMIT_MS` changed to 9000, the new test fails ("Connected" expected after 10 s of silence). With 25000,
the old and the new test both fail. With 20000, the old and the new test both pass: the clock also moves in real time
while `expect` waits.
