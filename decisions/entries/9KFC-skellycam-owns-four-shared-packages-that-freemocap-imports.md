# 9KFC — SkellyCam owns four shared packages that FreeMoCap imports

**Status:** accepted, 2026-12-15 (owner, questions Q2 and Q10 to Q28 of the review of this branch). No part is built
in this repository. Each switch absorbs its rules, so the entry stays `accepted` until the last switch.

## Decision

1. **Four packages.** SkellyCam holds the source of `@skellycam/style`, `@skellycam/player`, `@skellycam/cameras` and
   `@skellycam/certify`. Four, not one, so that another repository can take only some of them.
2. **Form.** A package is a folder with a `package.json` and a list of exports. FreeMoCap reads its TypeScript source
   from the checkout `../skellycam`. Nothing is published and there is no build step. The four packages have the
   version of SkellyCam. FreeMoCap pins one SkellyCam commit.
3. **Dependencies.** `style` and `player` need no other package, and `player` needs no React. `cameras` needs `style`
   and `player`. `certify` needs `style`. No package imports the code of an app.
4. **Content.** `cameras` holds the camera list, the controls, the settings, the preview cell, the rotation selector
   and the gate of an unchecked camera model. `certify` holds the certify screens with the dialog of that gate. The
   Python package `skellycam` holds the certify server code that the two apps share.
5. **What stays in FreeMoCap.** The skeleton overlay and the charuco line, which use slots of the preview cell. The EP
   checks and the GPU checks, `certify-app-values.tsx` and `freemocap/certification.py`.
6. **Behaviour after the switch to `cameras`.** FreeMoCap gets the display-only pause of SkellyCam, also during
   realtime processing. SkellyCam applies each change immediately, so the auto-apply switch and "Recommend" go away.
   Saved settings stay. The package owns its texts and translations.
7. **Order.** `style`, `player`, `cameras`, `certify`. FreeMoCap switches after each one. The old copy goes away in
   the commit of the switch, when the tests and a Playwright run of the app pass. The check in an installed build is
   part of the prerelease checklist.
8. **Versions.** Before the first switch, freemocap-ui takes the exact versions that skellycam-ui uses for React,
   Vite, TypeScript, Redux Toolkit and the translation libraries.
9. **One pin.** When [`dom/github-dependencies`](../../AGENTS.md#3-install-and-test) merges, `tools/checkout_ci_dependencies.py`
   gets SkellyCam at the commit that `uv.lock` names. Then one pin covers the Python part and the UI part.
10. **Python.** `specs/host-api.md` of SkellyCam lists the modules that FreeMoCap product code imports. A test of
    FreeMoCap fails on an import that is not in the list. No module moves or changes its name.

The switch to a package supersedes the copy rule of that package: `style` in
[ADR-D3Z6](D3Z6-one-ui-style-system-with-a-ratchet-check.md), `player` in
[ADR-42TW](42TW-freemocap-ui-takes-the-skellycam-player-as-a-checked-copy.md) and `certify` in
[ADR-3EPR](3EPR-shared-certify-folders-that-skellycam-copies.md). Until that switch, the copy rule applies. The switch to
`cameras` changes the pause rule of [ADR-SF47](SF47-no-camera-pause.md).

FreeMoCap took `style` on 2026-12-16, and this entry supersedes
[ADR-D3Z6](D3Z6-one-ui-style-system-with-a-ratchet-check.md). Its rules that stay: items 2, 3, 5 and the
shared parts of item 4 are in [freemocap-ui/AGENTS.md#ui-rules](../../freemocap-ui/AGENTS.md#ui-rules); items 7 and 9
are in [AGENTS.md#ui-style](../../AGENTS.md#ui-style); the skill path of item 7 is in
[AGENTS.md#2-skills](../../AGENTS.md#2-skills). Item 6: the app has no theme toggle. Changed: `@skellycam/style` holds
the shared files and the two lint files of items 1 and 8. `tools/check_ui_style.py` reads its tokens from
`../skellycam`. The tile colours of item 4 go with `@skellycam/player`.

FreeMoCap took `player` on 2026-12-16, and this entry supersedes
[ADR-42TW](42TW-freemocap-ui-takes-the-skellycam-player-as-a-checked-copy.md). Its item 7 (two players for now) stays in
[freemocap-ui/AGENTS.md#module-rules](../../freemocap-ui/AGENTS.md#module-rules). Its other items end: the app imports
`@skellycam/player`, and SkellyCam runs the tests of the player.

## Reason

- The two apps copy the same code in three directions. The copy tools, the hash records and the boundary tests exist
  only for the copies, and each shared change needs two commits in two repositories.
- A list of exports states what FreeMoCap can use. Nothing states it today.

## Consequences

- A change of the shared style starts in SkellyCam.
- The two apps change a shared dependency version together.
- A clone of FreeMoCap alone does not hold the UI source. The script of item 9 gets it.

## Alternatives rejected

- **One package with four entry points.** Another repository could not take one part only.
- **Published npm packages.** They add a release step, and nothing outside the two apps uses them today.
- **The copies of today.** See Reason.

## Open work

See [open-work.md](../open-work.md).
