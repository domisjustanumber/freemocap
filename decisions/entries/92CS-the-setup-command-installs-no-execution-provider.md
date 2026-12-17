# 92CS — The setup command installs no execution provider

**Status:** absorbed into [tools/setup_from_source.py](../../tools/setup_from_source.py), 2026-12-17 (owner; PR: pending).
It supersedes part 2.3 of [V4YS](V4YS-one-setup-command-for-a-run-from-source.md).

## Decision

1. `tools/setup_from_source.py` does two things: the skellycam folder at the commit of `uv.lock`, and `npm ci` in
   `freemocap-ui`. All other rules of ADR-V4YS stay.
2. It does not run `skellytracker-eps install`. The app offers the execution provider, with its JPEG decoder, in the
   Download components dialog ([ADR-NDV8](NDV8-component-downloads-and-certify-off.md)).

## Reason

- ADR-V4YS ran the install because the app had no install button for an NVIDIA provider. ADR-NDV8 added one.
- A failed install made the command fail. In the app, a failed provider falls back to the CPU with a notice.

## Consequences

- `[NV]`: that the dialog installs the NVIDIA wheel pack on a real RTX system. Run it once before a reviewer relies on it.

## Open work

None.
