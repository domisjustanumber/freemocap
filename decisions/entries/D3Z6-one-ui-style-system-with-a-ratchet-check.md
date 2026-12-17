# D3Z6 — One UI style system for FreeMoCap and SkellyCam, with a ratchet check

**Status:** superseded by [9KFC](9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md), 2026-12-16 (PR:
pending). It was accepted on 2026-12-11 (owner; the grilling of the review of Pooya's style system, Q1 to Q30).

## Decision

1. **One system.** Pooya's structure (ramps, then semantic tokens, then domain tokens, the shared
   components and the utilities) holds Jon's Skull colours. freemocap-ui is the source.
   `tools/style_copy.py` copies the shared files into skellycam-ui and records them in
   `skellycam-ui/style-copy.toml` (Q1, Q2, Q17, Q29).
2. **Fonts.** Inter for controls, JetBrains Mono for data (Q3).
3. **Status colours.** Error red, warning orange, info light teal, recording coral. No yellow (Q16).
   The "Warning" of the Certification dialog
   ([3BJ7](3BJ7-a-failed-camera-is-a-yellow-warning-when-another-camera-passed.md)) keeps its token
   `--color-warning-text`; that token is now orange.
4. **Shared parts.** One `Tooltip` on the browser top layer (the tooltip layer is gone), a `Modal`
   shell with z-index tokens, a danger `Callout`, `.data-table`, `.chip`, the settings layout and
   chart colours `--chart-camera-1` to `-10` (Q4 to Q7, Q9, Q10, Q19). The player tile reads the
   tokens and keeps literal fallbacks (Q20).
5. **Scale.** Type and corner sizes snap to the scale (Q8). Disabled controls dim by colour (Q11).
6. **Theme.** The theme toggle is removed (Q14).
7. **Check.** `tools/check_ui_style.py` reads `[check_ui_style]` of `kit.toml`. A file fails when a
   rule count goes over `freemocap-ui/ui-style-baseline.json`. The pre-commit hook, the CI step of
   `test.yml` and the agent hook `tools/ui_style_hook.py` run it (Q13, Q30). The skill
   `ui-style-system` is in `.agents/skills/`; `.claude/skills/ui-style-system` is a link to it.
8. **Linters.** `stylelint.config.mjs` and `eslint.ui-style.mjs` travel as files. They run when their
   packages are installed (Q24, Q28).
9. **Kit.** The check, the hook, the skill and the AGENTS.md text go to the agents and ADR kit as the
   unit "UI style", kept apart from other kit work (Q25, Q27).

## Reason

New screens in both apps added literal colours, raw buttons and dialogs, z-index numbers and sizes
off the scale, and the two copies of the tokens split. No check found it.

## Consequences

- A UI change that adds a finding fails the commit hook and CI. Lower counts are written to the
  baseline in the same commit. A raised count needs the owner and a new entry.
- A change to a shared style file is made here first, then copied to SkellyCam.

## Evidence

The review and the grilling: the Claude Doc of the review (owner's copy), 2026-12-11.

## Alternatives rejected

- A separate dark and light theme (Q14): no CSS read the switch.
- A strict check from day one (Q13): it would stop each commit until the whole UI is clean.

## Not repeated

## Open work

- Bring the baselined findings to zero: disclosure headers as a shared component, runtime geometry
  that still uses inline styles.
- Install stylelint, eslint and typescript-eslint, then add `npm run lint:ui` to CI.
