# Decision log

This log records the technical decisions of FreeMoCap Core, with their reasons and evidence. Read this
file and [open-work.md](open-work.md) before you change code, a normative document, a workflow or the agent instructions. The
[Rules](#rules) tell you which entries to read
([ADR-J18H](entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md)).

Each entry gives the decision, its reason, the evidence (when there is evidence), the alternatives
rejected and a "Not repeated" section for pitfalls already found. When a decision changes, add a new
entry that supersedes the old entry in full. The body of a decided entry changes only by the edits
that the skill [`change-decision-log`](../.claude/skills/change-decision-log/SKILL.md) allows. To write an entry,
load that skill and use [template.md](template.md).

## Index

### Active

These entries are `accepted`.

| # | Decision | Status |
|---|----------|--------|
| [YZC3](entries/YZC3-start-check-required-run-and-lock.md) | Start check: when required, what it runs, lock, release, crash marker | accepted |
| [5ZRX](entries/5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md) | Full benchmark: offer, consent, download guard, lock, cancel, clean-up | accepted |
| [SF47](entries/SF47-no-camera-pause.md) | No camera pause in the UI, the state or the client | accepted |
| [2X7F](entries/2X7F-one-camera-backend-in-the-validation-tools.md) | Validation tools: one camera backend; `workload.backend` stays `python` | accepted |
| [R5WP](entries/R5WP-camera-rows-follow-the-skellycam-ui.md) | Camera rows as in the UI of skellycam | accepted |
| [J8XF](entries/J8XF-hands-only-realtime-pipeline.md) | Hands-only realtime pipeline: names, mapping, pairing | accepted |
| [VW2S](entries/VW2S-upright-images-for-calibration-and-tracking-and-no-v2-alpha-takes.md) | Upright images for calibration and tracking in both paths; no v2 alpha takes | accepted |
| [0QFM](entries/0QFM-realtime-reads-by-group-frame-ring-generation-and-close-result.md) | Realtime reads by group frame; ring generation stop; a camera not closed at exit is fatal | accepted |
| [2MN9](entries/2MN9-camera-tile-lines-from-the-model-tracker-connections-and-dot-outline.md) | Camera tile: detector lines from `tracker_connections` of the model in the same frame; dot outline | accepted |
| [3C92](entries/3C92-the-server-holds-the-clear-of-the-live-calibration.md) | The server holds the clear of the live calibration; three events end it | accepted |
| [77EQ](entries/77EQ-rtmpose-pipeline-choice-and-the-quick-check-runs-default.md) | RTMPose "Pipeline" choice: Default and High res; the quick check always runs Default | accepted |
| [4YW3](entries/4YW3-model-file-download-from-the-pipeline-row.md) | Model files of the chosen pipeline: row state from the plan, dialog, consent rule, one job, no hold | accepted |
| [V7Y4](entries/V7Y4-user-text-when-model-files-are-absent-at-a-start.md) | Absent model files at a start: freemocap's own text, from the error type, realtime and posthoc | accepted |

### Proposed

These entries wait for a decision of the user. Section is the section or area of the change, or
`none`.

| # | Decision | Section | Status |
|---|----------|---------|--------|
| [ENY6](entries/ENY6-test-isolation-for-certification.md) | Certification test isolation: scratch stores, no relay, download or hardware | none | proposed |

The entries that are `rejected`, `superseded by XXXX`, `absorbed into <path>#<anchor>`,
`evidence; used by XXXX`, `evidence; replaced by XXXX` or `done` are in [historical.md](historical.md).
The entries that are `evidence` are in [evidence.md](evidence.md).

## Open work

The open work is in [open-work.md](open-work.md).

## Rules

<!-- kit:reading-rules -->
- Read the Active entries that apply to your task. Then you do not repeat a settled question. Before
  you make a measurement, scan the rows of `evidence.md` of each log, and read the entries that
  apply. Then you do not repeat a completed measurement. `evidence.md` and its entries are not in
  the read path. Read a Proposed entry only for work in its section, or when a skill
  tells you to. Read an entry of [historical.md](historical.md) only to find the reason for a
  decision.
- A decision that a document or code refers to must be in an entry. "This log" in an older entry or
  in the Rules means all logs.
- Delete an open-work item when the work is done. Put a dated fact in `open-work.md` or in an
  entry, not in `AGENTS.md`.
- Before you add or change an entry, a status or a row of a table, load the skill
  [`change-decision-log`](../.claude/skills/change-decision-log/SKILL.md). It gives the rules for
  each change to a log.
<!-- /kit -->
