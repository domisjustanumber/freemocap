# RCP7 — Level quick: a target time of 30 s, and no check is skipped for time

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#levels-and-run-order](../../current-work-plans/02-pipeline/certification.md#levels-and-run-order),
[current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap](../../current-work-plans/02-pipeline/certification.md#level-quick-the-checks-of-freemocap),
2026-12-09 (PR: pending). It was accepted on 2026-12-09 (owner).

## Decision

The owner said on 2026-12-09: "the 30s rule is a rough target, not a hard and fast rule. We should still time tests
on this machine and aim for ~30 seconds, but it's ok if they take a few seconds longer and will likely take longer
again on slower machines, and less time on faster machines".

This entry changes the rule of the time budget of freemocap in
[ADR-6YY0](6YY0-quick-level-budget-session-checks-and-preview-payload.md) items 2, 4, 5 and 9. The other rules of
that entry do not change.

1. **All checks run.** The quick module of freemocap always runs all nine checks. No check is skipped for time.
   freemocap gives no `over-budget` at level quick. `over-budget` stays a reason code of the certify contract.
2. **Target.** The target of the quick module of freemocap is 30 s (`QUICK_TARGET_SECONDS` in
   `freemocap/certification.py`, before `QUICK_BUDGET_SECONDS`). It is a target, not a limit. It is the
   `seconds_estimate` of the quick plan, and nothing else. A run can take a few seconds more. A slower system takes
   more time, and a faster system less.
3. **No estimate of a check.** The estimates `POSTHOC_SECONDS`, `REALTIME_SECONDS` and `PREVIEW_SECONDS` are removed.
   Only the budget gate used them. Each long check keeps its own timeout (`POSTHOC_TIMEOUT_SECONDS`,
   `REALTIME_TIMEOUT_SECONDS`, `SPAWN_TIMEOUT_SECONDS`). A hung check ends with `timed-out`.
4. **Measured times.** The certification spec holds the measured times with their date and system. Measure them
   again when a check changes.
5. **Contract limit.** The limit of the contract stays: the whole quick run of all packages together takes no more
   than 2 minutes (`../skellycertify/report-format.md` section 2.7, rule 1 of level quick).

## Reason

- The owner wants a target, not a gate (his words above).
- The gate skipped `realtime-session` with `over-budget` in 5 of 5 runs in a new process on the dev system. Thus the
  quick run did not show that a realtime session can start and run, which rule 1 of level quick of the contract asks.
- The contract asks no package for a time gate of its own.
- The owner refused speed work: "we only need to optimise if it saves a significant amount of time, a few seconds is
  not worth it".

## Consequences

- The UI shows "up to about 30 seconds" for the part of freemocap, 5 s more than before.
- The first question of "The realtime check" in [open-work.md](../open-work.md) is answered: it always runs.
- `[NV]`: the time on a slower system and in an installed build.

## Evidence

All runs were on one Windows 11 system: a 20-core Intel desktop CPU, 64 GiB RAM, an NVIDIA RTX 3070, Python 3.13.18,
a source checkout, no camera. Not measured: a slower system, an installed build, a cold file cache.

1. **Total, with the gate removed.** Tool: [`scripts/RCP7_time_quick_module.py`](../scripts/RCP7_time_quick_module.py)
   (5 new processes, each times the call `freemocap.certify("quick")`). Command:
   `uv run python decisions/scripts/RCP7_time_quick_module.py <scratch data folder>`. 5 runs: 26.70, 27.31, 27.65,
   28.03 and 30.83 s. Median 27.65 s, spread 26.70 to 30.83 s. All nine checks ran in each run: `pass` or
   `record-only`. The one evidence reason was `modified-tree`, because the tree held this change before its commit.
2. **Parts and the old gate.** On the same day, before this change, a wrapper around `freemocap.certify("quick")`
   measured the parts. The wrapper was not kept. With the gate on, `realtime-session` was `not-run` with
   `over-budget` in 5 of 5 runs. With the gate off by a patch, 5 runs took 26.85 to 27.62 s, median 27.34 s. The
   parts (median of the 5 runs): the git tree read before the first check 3.0 s (a source checkout only),
   `spawn-child` 0.7 s, `posthoc-session` 12.2 s, `realtime-session` 10.6 s, `preview-payload` 0.4 s, the other
   checks 0.3 s.
3. The raw output of the runs was not kept.

## Alternatives rejected

- **Keep the gate with a larger budget.** A slower system still skips a session check, and the run then does not
  show that the session can run.
- **Make the checks faster.** The owner refused it: a few seconds are not worth the work.
