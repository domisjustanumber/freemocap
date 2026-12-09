# 4BG5 — One harness baseline set for each system

**Status:** absorbed into [freemocap-ui/AGENTS.md#module-rules](../../AGENTS.md#module-rules), 2026-12-09 (PR:
pending). It was accepted on 2026-12-09 (owner: "agree" to the question of the coordinator, below).

## Decision

The owner agreed to this text: "one set for each system, named by system, as the other snapshot folder of the UI
already does. The Mac set stays as it is and is marked stale and not verified, because I cannot make Mac pictures
here. I also correct the false statement in the baseline document."

1. `npm run test:harness` compares each screen with the picture of its own system.
   `snapshotPathTemplate` in `playwright.harness.config.ts` is `{testDir}/visual-baselines/{arg}-{platform}{ext}`.
   A file is named `<name>-win32.png` or `<name>-darwin.png`. This is the suffix of the default snapshots in
   `e2e/ui-refactor-baseline.spec.ts-snapshots/`.
2. The `win32` set is the 11 pictures that Windows 11 made on 2026-12-09.
3. The `darwin` set is the 11 old pictures of 2026-11-03, renamed. It is stale and not verified `[NV]`.
4. There is no `linux` set. On Linux, Playwright fails each compare as a missing snapshot. This is the same behaviour
   as for the default snapshots, which have only `win32` pictures.
5. Make or refresh a set only on its own system.

## Reason

- `UI-TEST-BASELINE.md` and the comment of `playwright.harness.config.ts` said that one set must match pixel for
  pixel on each OS. This is false. The same code rendered on Windows differs from the macOS set in each picture.
- Without a set for each system, the harness fails on all systems but one, and a refresh on one system breaks the
  other.

## Consequences

- The harness passes on macOS only after a Mac makes the `darwin` set again. See [open-work.md](../open-work.md).
- A Linux run gives 11 failed compares until a Linux set exists.

## Evidence

- Playwright 1.63.0, `npm run test:harness` on Windows 11, with the code of the earlier pass before the contrast
  repair, against the old single set (the macOS pictures): each compare failed with 25,000 to 40,000 different
  pixels, all in the text (`threshold:0,maxDiffPixels:0`). Measured by the coordinator; the count of runs is not
  recorded.
- The `darwin` pictures also show older code: for example a camera backend select, which the UI no longer has, and
  no Certification tab.

## Alternatives rejected

- One set for all systems: the text renders differently on each OS also with the render flags of the config.
- A delete of the macOS set: no Mac is here to make a new one, and the old set keeps the reference of that system.
