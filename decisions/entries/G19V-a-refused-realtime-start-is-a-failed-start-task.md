# G19V — A refused real-time start is a failed start task of the server

**Status:** absorbed into [freemocap/tests/test_realtime_startup_routes.py](../../freemocap/tests/test_realtime_startup_routes.py),
[freemocap-ui/src/services/server/realtime-progress.test.ts](../../freemocap-ui/src/services/server/realtime-progress.test.ts),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (the owner agreed (Q171), relayed by the coordinator).

## Decision

The agreed sentence: "a refused start shows red (server change)". The owner agreed (Q171).

1. **Refused.** A refused start is a `StartRefused` of `POST /realtime/apply` (`realtime_router.py`). It comes
   before `RealtimeStartupStatus.begin`. These are the cases of
   [ADR-M6VA](../../freemocap-ui/decisions/entries/M6VA-the-realtime-control-shows-the-start-state-of-the-server.md),
   Consequences: the busy rule and the start check (`refuse_pipeline_start`), an unavailable execution provider
   (`refuse_unavailable_execution_provider`), and no camera group. The camera checks of the route are now refusals:
   409 `no-camera-group`, `multiple-camera-groups` and `no-camera-configs`, with the old messages. Before, they were
   500.
2. **Server state.** `RealtimeStartupStatus.refused(error)` registers a new `realtime_startup` task with status
   `failed`, phase `refused`, `result.pipeline_id` null, and the refusal message as `error`. It does not change an
   active startup, its task or the `/realtime/startup` snapshot. The HTTP answer does not change.
3. **Client.** No UI logic changes. `realtimeIndication` already gives `failed` for the newest task when it is
   `failed` with a null `pipeline_id`. Thus the control shows `stop-alert-icon` in the danger colour, with the
   description "Failed". The label, the title, the click and the enabled state do not change. The next click sends a
   new request with the current settings. The red state ends at a new start, a disconnect or a new server, as
   [ADR-M6VA](../../freemocap-ui/decisions/entries/M6VA-the-realtime-control-shows-the-start-state-of-the-server.md)
   says. A failed HTTP request alone is still not red.

## Reason

- The refusal is an observation of the server. The task snapshot is a complete message of the server, so the client
  shows it with no stored client error (root `AGENTS.md`, self-describing transport).
- Before this change, a refusal made no task, so the control showed `off` and only the banner showed the error
  (open work of ADR-M6VA in [freemocap-ui/decisions/open-work.md](../../freemocap-ui/decisions/open-work.md)).

## Consequences

- A refused update while a pipeline runs (for example new settings with an unchecked execution provider) shows red
  while the old pipeline runs on. A stop does not end it, because the refused task names no pipeline. The next start
  ends it.
- A refusal during an active startup is the newest task. The control shows red, also when that startup completes
  later. This race needs a refusal of the execution provider while another start of this server runs.
- `[NV]`: the real app with a real refusal. Only the tests below ran.

## Evidence

- `freemocap/tests/test_realtime_startup_routes.py`,
  `test_a_refused_start_is_a_failed_task_and_leaves_an_active_startup_alone`, and
  `freemocap/tests/test_quick_check.py`, `test_the_start_routes_answer_the_refusal_with_its_reason`.
- `freemocap-ui/e2e/realtime-processing-control.spec.ts`, first test: the rendered control after a refusal and the
  failed task of the server, after a server restart, after edited settings and a new click, and after a late answer
  of an obsolete request.

## Alternatives rejected

- A red state from the HTTP error of the client: it is a historical client error, not a server observation.
- One task state for a refusal and the active startup: a refusal would mark the active startup as superseded, and its
  late frames could not make it ready.
