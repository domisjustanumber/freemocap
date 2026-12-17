# NDV8 — With certify off the app needs no check, and one "Download components" dialog offers the model files and the provider

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#start-check](../../current-work-plans/02-pipeline/certification.md#start-check),
[current-work-plans/02-pipeline/certification.md#busy-rule-and-locks](../../current-work-plans/02-pipeline/certification.md#busy-rule-and-locks),
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
[current-work-plans/02-pipeline/certification.md#ep-packs](../../current-work-plans/02-pipeline/certification.md#ep-packs),
[current-work-plans/02-pipeline/certification.md#certify-off-and-component-downloads](../../current-work-plans/02-pipeline/certification.md#certify-off-and-component-downloads),
[freemocap-ui/AGENTS.md#ui-rules](../../freemocap-ui/AGENTS.md#ui-rules),
2026-12-17 (absorbed at landing; PR: pending). It was accepted on 2026-12-17 (owner).

## Decision

This decision changes [ADR-3H7Y](3H7Y-no-relay-address-turns-certify-reporting-off.md) item 4,
[ADR-BMA1](BMA1-windows-ml-ep-pack-install-and-remove.md) items 1 and 3 and
[ADR-4YW3](4YW3-model-file-download-from-the-pipeline-row.md) item 2 (the fp16 text). It supersedes
[ADR-F46B](F46B-the-first-start-window-offers-the-model-files.md). The kept rules of ADR-F46B (one downloader, no lock,
the slot `beforeStartCheck`, no download in a setup command) are in
[Start check](../../current-work-plans/02-pipeline/certification.md#start-check) item 7.

1. **Certify off.** Certify is off when `relay.reporting_enabled()` of `skellycam.certify_app` is false. Then the
   product works with no check and no certify prompt. The server calls `set_check_rule(reporting_enabled())` of
   skellytracker before it makes an `InferenceService`, sets `ask_unchecked` to the same value, and
   `POST /freemocap/certify/quick_check` answers 409 `reporting-off`. The UI shows no certify surface: no button, no
   dialog, no lock, no camera pop-up, no quick check panel, no check text in the provider list, no "File report". The
   command line and `certify()` in Python stay. With certify on, the checks stay as strict as before.
2. **"Download components".** One content lists the absent model files of the pipeline and one ticked row for the
   provider of the `add-pack` offer of skellytracker, with its label, size, licence link and JPEG decoder. There is
   never a row for an experimental provider. One "Download" starts each ticked item; the two parts fail independently.
   Certify off: a `Modal` of size `lg` that opens by itself one time in each app session, only when a model file of the
   default pipeline is absent; the welcome pop-up waits for it. Certify on: the same content in the slot
   `beforeStartCheck`; an install never starts a quick check.
3. **Layout.** The tick boxes align with the "File" header, the file name and its "for ..." label share a baseline,
   fp16 is "for some GPU providers", and no row wraps.
4. **Button order.** The action or next-step button is at the right. A less important button is at its left.
5. **No claim for an install.** An EP pack install takes no claim. The person can use the app during it. A remove keeps
   the busy rule. A server shutdown cancels an install.
6. **Provider list.** "Auto" and each provider that is not `unsupported`, experimental too, installed or not; a
   download icon marks one that is not installed. A choice of one that is not installed opens the same dialog; the
   setting changes only when the install is done. An experimental provider shows a warning; one with no download asks
   "Use it" one time (`POST /freemocap/onnx/execution_providers/opt_in`). With certify off, a provider that failed here
   stays in the list, and "Use it" clears the failure (`POST /freemocap/onnx/execution_providers/clear_failure`).
7. **CPU fallback.** When Auto chose a GPU provider that cannot start, the run uses the CPU provider, and
   `app_state.cpu_fallbacks` gives the notice. A named provider still stops with its error.

The full rules are in [Certify off and component downloads](../../current-work-plans/02-pipeline/certification.md#certify-off-and-component-downloads).

## Reason

- A reviewer build has no relay. Before this decision it still locked the app for a start check and asked about
  cameras, but it could not send the result.
- A new user needs the model files and, on most GPUs, a provider before the first run. One dialog with one "Download"
  is one step.
- The Windows ML install does not register the package in ONNX Runtime (only `ensure_ready` does), so an install has
  no conflict with a running session. A remove has one: a running session holds the package (`package-in-use`).
- The person chose Auto, not a provider. A run on the CPU with a notice is better than no run.

## Consequences

- The notice and the routes are tested with stand-ins only. `[NV]`: a real wheel pack install, a real Windows ML
  install during a run, and a real GPU session failure that falls back to the CPU.

## Alternatives rejected

- **A busy rule for each install.** The person cannot use the app for minutes, and the code has no reason for it.
- **A separate pop-up for the provider.** It adds a second step to the model files dialog.

## Open work

None.
