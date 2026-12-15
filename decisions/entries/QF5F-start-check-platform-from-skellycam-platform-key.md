# QF5F — The start check reads its platform from skellycam's `platform_key()`

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#start-check](../../current-work-plans/02-pipeline/certification.md#start-check),
2026-12-15 (absorb at landing; PR: pending). It was accepted on 2026-12-15 (owner: the open work of ADR-KW7P).

## Decision

This entry changes item 1 of [ADR-KW7P](KW7P-start-check-lock-by-platform-and-one-record-at-the-end.md). The other
items of ADR-KW7P stay.

1. For freemocap, `platform_key()` in `freemocap/certify_app/start_check.py` gets the platform from
   `skellycam.platform_key()` (skellycam ADR-99EA), through `_platform_key` of `freemocap/certify_values.py`. This is
   still the one call site of the key.
2. The report writer keeps its own `host.os.key` from `_host()` of `freemocap/certification.py`, by the rule of
   skellytracker. A test checks that the two keys are equal on the system that runs it.

## Reason

- skellycam and freemocap share the certify screens. With one function, both apps lock and unlock on the same
  platform.
- The open work of ADR-KW7P asked for this when skellycam has the shared function. skellycam has it on
  `dom/native-jpeg` (`c48876743`).

## Consequences

- freemocap needs a skellycam with `platform_key()`.
- The lock key and the report key come from two functions. They can differ on a system where the two rules read
  the OS in different ways. Until a certify report from such a system gives the result, this is `[NV]` on Linux and
  macOS.
