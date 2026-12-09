# TCW5 — Dim a working control by colour, not by opacity

**Status:** absorbed into [freemocap-ui/AGENTS.md#module-rules](../../AGENTS.md#module-rules), 2026-12-09 (PR:
pending). It was accepted on 2026-12-09 (owner: "agree" to the question of the coordinator, below).

## Decision

The owner agreed to this rule: "dim a working control with a colour of at least 4.5 to 1, not with opacity".

1. A control that still works, but is shown dimmed, gets a text colour with a contrast of at least 4.5:1 on its
   background. Do not dim it with `opacity`.
2. The Certification button is dimmed while the UI is not connected. Its wrapper in
   `src/components/certification/CertificationDialog.tsx` sets `--color-text-primary` to `var(--color-text-muted)`.
   The quaternary rule of `src/styles/button-sm.css` colours the label with `--color-text-primary`, so a colour class
   has no effect.
3. On `--color-bg-tertiary`, use `--color-text-muted`. Do not use `--color-text-inactive` or `--color-text-help`
   there.
4. The comment of `--color-text-inactive` in `src/styles/color.css` now gives its contrast on
   `--color-bg-tertiary`. No colour changes.

## Reason

- `opacity: 0.5` mixes the text with its background. The label then fails WCAG AA (4.5:1) for normal text.
- The comment of `--color-text-inactive` said 4.5:1 "on all three surfaces". This is true for the surface rungs
  (ground, raised, control), and false on `--color-bg-tertiary`.

## Evidence

WCAG 2 contrast ratio, computed from the hex values of `src/styles/color.css`:

| Text | Background | Ratio |
|---|---|---|
| `--color-text-primary` (`#e1e5e5`) at `opacity: 0.5` (`#8b9292`) | `--color-bg-tertiary` (`#353f40`) | 3.42:1 |
| `--color-text-muted` (`#babfc0`) | `--color-bg-tertiary` | 5.84:1 |
| `--color-text-inactive`, `--color-text-help` (`#909596`) | `--color-bg-tertiary` | 3.58:1 |
| `#909596` | `--color-surface-ground`, `--color-surface-raised` | 5.90:1, 5.24:1 |

## Alternatives rejected

- `--color-text-inactive` or `--color-text-help`: 3.58:1 on `--color-bg-tertiary`.
- A colour class on the button: the quaternary rule sets the label colour, so the class has no effect.
