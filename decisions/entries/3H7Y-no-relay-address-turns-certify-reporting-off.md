# 3H7Y — With no relay address, the app offers no hand-in, no issue form and no full benchmark

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
2026-12-16 (absorbed at landing; PR: pending). It was accepted on 2026-12-16 (owner).

## Decision

This decision changes item 2.3 of
[ADR-00BA](00BA-certify-relay-address-from-a-variable-or-an-ignored-file.md): no address no longer leaves the issue
form. The other items stay.

1. **The switch.** The relay address is the reporting switch. An address means that reporting is on. No address means
   that reporting is off. There is no second setting. Only the configuration counts: a relay that is down, or that
   answers `enabled: false`, does not change the switch.
2. **State.** `certification.reporting_enabled` of the app state gives the switch to the UI. When it is false, the UI
   shows no full benchmark, no hand-in, no issue form and no suffix on the Certification button.
3. **Routes.** When reporting is off, each `hand_in` route and the two `full_benchmark` routes answer 409
   `reporting-off`. The retry at the server start sends nothing.
4. **What stays.** The start check, "Check now" of a camera model and the quick check of one EP on one GPU work as
   before. The stores keep their reports. They are pending when reporting is on again.
5. **Not covered.** The switch does not change the command line or `certify("full")` in Python. A report has no field
   for it.
6. **Both apps.** The server part is in the shared folder `freemocap/certify_app/`, so SkellyCam has the same switch.

## Reason

- Outside reviewers get a build from the source code before the report server can take their reports. They must not
  see an option that files a report or that runs for a long time with no use.
- A clone has no address file, so a reviewer gets the correct build with no setup step. A developer who has the file
  keeps all options.

## Consequences

- An installer whose build has no variable `CERTIFY_RELAY_URL` also has no full benchmark and no issue form.
- A test of a hand-in route or of a full benchmark route must set the address variable to a local address.

## Alternatives rejected

- **A separate build flag.** It can disagree with the address, for example "on" with no address.
- **Only the UI hides the options.** An old page can still start a run or send a report.

## Open work

None.
