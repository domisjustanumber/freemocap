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
Run the tests of the player copy with `npm run test:player`.
Do not edit a file in `src/player/`. It is a copy of the skellycam player. A change goes to skellycam first
([root `AGENTS.md`](../AGENTS.md#5-decision-log)).
The copy is not an npm package and not an npm workspace.
`npm run test:player` skips the two T-TIM-24 tests with `--test-skip-pattern=T-TIM-24`.
These tests read Python files of skellycam by a path from the root of skellycam, so they can pass only in skellycam.
skellycam runs them.
`tsconfig.json` sets `allowImportingTsExtensions` and excludes `src/player/tests`.
`tools/test-sdk-integration.mjs` and `tools/check-ui-styles.mjs` skip the copy.
For now there are two players.
The shared player of the copy shows the live preview and the new recordings.
The `<video>` player shows the older recordings and the imported mp4 files.
The header comment of `e2e/take-playback.spec.ts` gives the conditions
([ADR-BDY2](decisions/entries/BDY2-new-recordings-open-in-the-shared-player-in-electron.md)).

`package.json` must pin `electron` to the exact version that `skellycam-ui` of skellycam pins.
`package-lock.json` must resolve `electron` to that version.
When skellycam changes its pin, change the pin of freemocap-ui in the same period.
Change a related package only when the new Electron needs it.
Check the changes of each Electron major version from the old pin to the new pin.

Dim a control that still works with a text colour of at least 4.5:1 on its background.
Do not dim it with `opacity`.
On `--color-bg-tertiary`, use `--color-text-muted`
([ADR-TCW5](decisions/entries/TCW5-dim-a-working-control-by-colour-not-opacity.md)).

`npm run test:harness` compares each screen with the baseline set of its own system in `e2e/visual-baselines/`.
A file is named `<name>-<platform>.png`.
Do not use one set for two systems, because the text renders differently on each OS.
Make or refresh a set only on its own system
([ADR-4BG5](decisions/entries/4BG5-one-harness-baseline-set-for-each-system.md)).
