# SHP0 — freemocap-ui uses the Electron version of skellycam-ui

**Status:** absorbed into [freemocap-ui/AGENTS.md#module-rules](../../AGENTS.md#module-rules), 2026-12-09 (owner
approved the absorb; PR: pending). It was accepted on 2026-12-08 (owner).

## Decision

`freemocap-ui/package.json` must pin `electron` to the exact version that the `skellycam-ui` package of the
skellycam repository pins. The version is 45.3.4.
`freemocap-ui/package-lock.json` must resolve `electron` to that version.
When skellycam changes its pin, freemocap-ui must follow the new pin in the same period.
A related package changes only when the new Electron needs it.

## Reason

Both apps run the shared player of skellycam. skellycam tests the player only on its pinned Electron
version. One Electron version for both apps means that one test result covers both apps.

## Consequences

- The Electron main process, the preload script and the windows of freemocap-ui run on Electron 45.
  The check on each OS is not verified until a real start and a certify report show it.
- freemocap-ui must check each Electron major version that skellycam skips.

## Evidence

- `electron` was `^35.0.3` and resolved to 35.7.5. It is now `45.3.4`, resolved in the lock file.
- `npx tsc --noEmit` passes. The 12 unit tests of `electron/main` pass.
- The code of `electron/` uses no API that Electron 36 to 45 removed.

## Alternatives rejected

- Keep Electron 35: the shared player is not tested on it.
