# 0V1T — The locked processing inputs look disabled

**Status:** absorbed into [freemocap-ui/e2e/processing-inputs-lock.spec.ts](../../e2e/processing-inputs-lock.spec.ts),
2026-12-14 (PR: pending). It was accepted on 2026-12-10 (owner, Q333; confirmed on 2026-12-14).

## Decision

1. The settings of each section in the Mocap processing window are a `fieldset`. The lock sets `disabled` and `inert`
   on it. Each control in it then shows its own disabled look.
2. The locked `fieldset` has the class `is-disabled`. It dims the texts by colour
   ([ADR-TCW5](TCW5-dim-a-working-control-by-colour-not-opacity.md)). It has no `opacity`.
3. The disabled "Process Mocap" button has no teal ring. The labels "Start from" and "Save results" are dimmed while
   their drop-downs are disabled.

This replaces `opacity: 0.7` of item 4 of [ADR-M90X](M90X-lock-processing-inputs-while-the-take-is-in-use.md). When
the inputs lock does not change.

## Reason

With `opacity: 0.7`, the switches stayed teal and the buttons kept their fill. The inputs looked free, but they did
not work.

## Evidence

- `e2e/processing-inputs-lock.spec.ts`: each button, input and drop-down of a locked section is disabled, the opacity
  is 1, and the disabled Process button has no ring.
