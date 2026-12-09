# 5BZG — The hand-in: the offered file, the network fallback, the first real send and the public fork

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#report-file-and-privacy](../../current-work-plans/02-pipeline/certification.md#report-file-and-privacy),
[current-work-plans/02-pipeline/certification.md#hand-in](../../current-work-plans/02-pipeline/certification.md#hand-in),
2026-12-09 (owner approved the absorb; PR: pending). It was accepted on 2026-12-04 (owner, 2026-12-04).

## Decision

This entry changes items 1, 4 and 10 of [ADR-5XXN](5XXN-hand-in-relay-and-test-mode.md) and item 11 of
[ADR-8BP8](8BP8-report-file-and-format-1-10-0.md). The other rules of these items and the other items stay.

1. **The offered file (5XXN item 1).** A run sends nothing. A file goes out only after the person chose to send it.
   The app must offer the exact file. "Submit report" sends at once, as built. A different button opens the exact
   file that a send gives.
2. **A network failure (5XXN item 4).** After a relay failure `network` (no connection, TLS, proxy or time-out), the
   app offers "Save file and open issue form" at once. The outbox copy and its retry at the next backend start stay,
   with the limit of item 4. The send answer and the outbox entry have `offer_issue_form` true, and the entry keeps
   `retry_pending` true.
3. **The first real send (5XXN item 10).** Issues #3 to #6 of 2026-11-20 came through the relay from alpha.25. The
   owner accepts issues #5 and #6 as the first real send. The owner ends the test mode himself. No agent and no test
   contacts the real relay.
4. **The public repository (8BP8 item 11).** Until the release, the public repository of freemocap is the fork of
   `domisjustanumber`. At the release, all repositories move to the `freemocap` owner. A freemocap module counts only
   as a record (`commit-not-public`) until its commit is on a pushed branch of that public repository. A push is the
   decision of the owner.

## Reason

- The owner keeps the built "Submit report". The person can still see each byte that goes out.
- A system with no internet must not need 3 server restarts to reach the issue form.
- The owner saw the issues of a real send from the app.
- Owner: "public repo for everything right now is domisjustanumber, but at release, everything will move to being
  owned by freemocap".

## Open work

[open-work.md](../open-work.md)
