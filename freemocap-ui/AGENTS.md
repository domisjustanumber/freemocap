# Instructions for `freemocap-ui/`

The root `AGENTS.md` also applies: [root `AGENTS.md`](../AGENTS.md).
This file holds only the rules for the work in this module.

## Decision log

This module has its own decision log: [`decisions/README.md`](decisions/README.md).
The Rules of the root log apply to it: [root Rules](../decisions/README.md#rules).
To write an entry, use the root template [`template.md`](../decisions/template.md).

- Put an entry in this log only when each file that its Decision section names or changes is in
  this module. Its file goes in `decisions/entries/`.
- Put all other entries in the root log [`decisions/`](../decisions/README.md). An entry for two or more modules goes
  there.
- Before you change a file in this module, read the root [`decisions/README.md`](../decisions/README.md) and the root
  [`decisions/open-work.md`](../decisions/open-work.md).
- Then read [`decisions/README.md`](decisions/README.md) and
  [`decisions/open-work.md`](decisions/open-work.md) of this module.
- Then read the Active entries of both logs that apply to your task.

Tools are in the root `tools/`. Scripts are in `scripts/` of the log that holds their entry.

## Module rules

Run the commands of this module in `freemocap-ui/`.
Run `npm install` before the first build or test.
Run the tests with `npm run test`.
Run the type check with `npx tsc --noEmit`.
Run the Playwright tests with `npm run e2e` (see [Playwright tests](#playwright-tests)).
The certify screens come from `@skellycam/certify`. Import only the names that its `index.ts` exports. The app gives
its values through `src/components/certification/certify-app-values.tsx`. SkellyCam holds the unit tests of the
package. The browser tests of the dialog in the app are in `e2e/certification-*.spec.ts`
([ADR-V99Y](../decisions/entries/V99Y-freemocap-takes-the-certify-code-of-skellycam.md)).
Do each manual UI check yourself: drive the UI with Playwright, then report what you saw.
Ask the user only for the part that Playwright cannot do, for example a check that needs a person in view of a camera.
A Playwright test must send no request outside its own servers.
Each file in `e2e/` must import `test`, `expect` and `_electron` from `e2e/fixtures/network-guard.ts`, not from
`@playwright/test`.
The guard refuses each other HTTP and WebSocket request, and the test fails with the list of the refused requests.
Answer such a request with `page.route` or `page.routeWebSocket` before the page sends it.
The guard allows each server that the spec starts in its own process.
For a server in another process, the spec must call `allowPort`.
No test can allow port 53117, because it is the real FreeMoCap server of the person.
The guard does not see a request of Node code, for example `fetch` in a spec or in an Electron main process
([ADR-G9NA](../decisions/entries/G9NA-network-guard-of-the-playwright-tests.md)).
`package.json` links `@skellycam/style`, `@skellycam/player`, `@skellycam/cameras` and `@skellycam/certify` from
`../skellycam/skellycam-ui/packages/` as `devDependencies`
([ADR-9KFC](../decisions/entries/9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md)).
Import a package only by its name and an export. A change of the shared style, player, camera screens or certify screens goes to
`../skellycam/skellycam-ui/packages/` first ([root `AGENTS.md`](../AGENTS.md#5-decision-log)).
`src/store/cameras-host.tsx` is the host of `@skellycam/cameras`. FreeMoCap keeps the realtime inclusion of each camera,
its switch in the `beforeSettings` slot of a camera row and the texts of a live tile. Only the package reads and writes the
virtual-camera setting. The playback tiles use the zoom hook of the package
([ADR-RS8B](../decisions/entries/RS8B-freemocap-takes-the-camera-screens-of-skellycam-cameras.md)).
SkellyCam runs the unit tests of the packages. This app runs the tests of its own code.
The links need `preserveSymlinks` in `vite.config.ts`, in `tsconfig.json` and in each esbuild bundle of a test, so
that React comes from `node_modules` of this app. An esbuild bundle also sets `jsx: 'automatic'`, because esbuild
reads no `tsconfig.json` below `node_modules`. A bundle with no output path loads `.css` as `empty`
(`e2e/fixtures/bundle-once.ts`).
For now there are two players.
The shared player of `@skellycam/player` shows the live preview and the new recordings.
The `<video>` player shows the older recordings and the imported mp4 files.
The header comment of `e2e/take-playback.spec.ts` gives the conditions
([ADR-BDY2](decisions/entries/BDY2-new-recordings-open-in-the-shared-player-in-electron.md)).

`package.json` must pin `electron` to the exact version that `skellycam-ui` of skellycam pins.
`package-lock.json` must resolve `electron` to that version.
When skellycam changes its pin, change the pin of freemocap-ui in the same period.
Change a related package only when the new Electron needs it.
Check the changes of each Electron major version from the old pin to the new pin.

`npm run test:harness` compares each screen with the baseline set of its own system in `e2e/visual-baselines/`.
A file is named `<name>-<platform>.png`.
Do not use one set for two systems, because the text renders differently on each OS.
Make or refresh a set only on its own system
([ADR-4BG5](decisions/entries/4BG5-one-harness-baseline-set-for-each-system.md)).

### Playwright tests

`npm run e2e` builds `dist/` and then runs `playwright.config.ts` with one worker for each two logical cores (`50%`).
`e2e/tracker-modal-host.spec.ts` reads the CSS of that build.
Do not run the routine Playwright tests with one worker
([ADR-GXZ9](decisions/entries/GXZ9-parallel-playwright-run-and-lighter-ui-tests.md)).
The run prints a list. It does not open the html report. `../.test-artifacts/e2e-results/results.json` has the time of
each test.
`playwright.config.ts` skips these specs. Each one runs with its own command:

| Spec | Command | Reason |
|---|---|---|
| `e2e/ui-refactor-baseline.spec.ts`, `e2e/ui-refactor-surfaces.spec.ts` | `npm run test:harness` | They compare the screens with the baselines, with one worker. |
| `e2e/jpeg-throughput.spec.ts` | `npm run test:bench` | It is a benchmark. It prints numbers and has no assertion. |

Write a test of a pure function as a node test in `src/` that `npm run test` runs, not as a Playwright spec. An example
is `src/components/mocap-setup/reference-transform.test.ts`.

These rules apply to a spec:

- Do not call `test.use({channel})` in a spec. A worker option in a spec makes a separate worker group, and the tests
  of that group start late. Set the browser channel with `FREEMOCAP_TEST_BROWSER_CHANNEL`. `playwright.config.ts` reads
  it.
- To open the whole app from source, open a page on `appUrl()` of `e2e/fixtures/app-server.ts`. It is one Vite server
  for each worker, with a Vite cache for each worker. Do not start a Vite server of the whole app in a test.
- The Electron window of a test shows off-screen and does not take the focus (`tools/media-electron.ts`,
  `tools/take-electron.ts`). Do not hide it. A hidden window paints no frames, and each click then waits for a stable
  element.
- When each test of a file builds the same bundle, use `buildOnce` of `e2e/fixtures/bundle-once.ts`. Do not use it
  when a plugin reads a value of one test.
- With the fake clock, use `fastForward` when only the passing of time is important. Use `runFor` only when each timer
  and each animation frame must run. The silence watchdog takes a tick more than 2 s late as a frozen page, so pass a
  long silence in steps of 1 s (`e2e/connection-loss.spec.ts`).
- Start one Python process for all the Python checks of one test.

## UI rules

The section "UI style" of the [root `AGENTS.md`](../AGENTS.md#ui-style) applies. Load the skill
`ui-style-system`.
SkellyCam holds the source of the shared style in the package `@skellycam/style`. Import it only by its name.
A change of the shared style goes to `../skellycam/skellycam-ui/packages/` first ([ADR-9KFC](../decisions/entries/9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md)).

- Colours: Skull colours are the colour layer. Use the semantic tokens of `color.css`. `.accent`
  is the teal primary action. Status colours: error red, warning orange, info light teal, recording
  coral. Do not use yellow.
- Fonts: Inter (`--font-sans`) for each control. JetBrains Mono (`--font-mono`) for data only:
  numbers in tables, logs and timings.
- Scale: type 11, 12 or 13px (headings 14, 16 or 20px). Corners 4, 6, 8 or 12px, or 999px for a
  pill; 1 or 2px only for a mark of 12px or less. Use the utilities of `utilities.css` for gaps
  and padding.
- Controls: ButtonSm, IconButton, Checkbox, ToggleComponent, SegmentedControl, ValueSelector,
  NameDropdownSelector, TextSelector, DropdownButton. Do not write a raw control in a screen.
- Tooltips: use `Tooltip`. It uses TooltipSurface and the top layer. Do not copy tooltip markup.
- Dialogs: use the modal shell (`Modal` and `ModalWindowControls`, see `MODAL-CONTRACT.md`) and
  the z-index tokens. Do not make an overlay in a screen.
- Button order: put the action button or the next-step button at the right. Put a less important
  button, for example "Cancel" or "Skip", at its left
  ([ADR-NDV8](../decisions/entries/NDV8-component-downloads-and-certify-off.md)).
- Errors on a surface: use `Callout` with the `error` tone.
- Tables: `.data-table`. Chips and badges: `.chip`.
- Settings screens use the settings layout. Toolbars, side panels and camera tiles use Pooya's kit.
- Charts: the series colours are `--chart-camera-1` to `--chart-camera-10`.
- Disabled: dim a control that still works with a text colour of at least 4.5:1 on its background.
  Do not dim it with `opacity`. On `--color-bg-tertiary`, use `--color-text-muted`
  ([ADR-TCW5](decisions/entries/TCW5-dim-a-working-control-by-colour-not-opacity.md)).
- Names: PascalCase for component files, kebab-case for CSS files, other modules and classes.
  Icons: the class `name-icon` and the file `name_icon.svg`. Rename a file only when you change it.
