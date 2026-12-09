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
| [4TK3](entries/4TK3-certification-work-division-run-order-and-platforms.md) | Certification: work of each package, run order, validation on each platform | accepted |
| [FS1H](entries/FS1H-exit-notice-and-shutdown.md) | Close: `POST /shutdown` first; exit notice; GPU session end before a kill | accepted |
| [FG8V](entries/FG8V-busy-rule-and-admission-lock.md) | Busy rule: no work during a check, no check during work; one lock | accepted |
| [WKE6](entries/WKE6-unchecked-pairs-in-the-ep-setting.md) | Unchecked EP and GPU pairs: marks, prompt, one-pair quick check, texts | accepted |
| [YZC3](entries/YZC3-start-check-required-run-and-lock.md) | Start check: when required, what it runs, lock, release, crash marker | accepted |
| [6YY0](entries/6YY0-quick-level-budget-session-checks-and-preview-payload.md) | Level quick: budgets, nine checks, session and realtime checks, `preview-payload` | accepted |
| [5ZRX](entries/5ZRX-full-benchmark-offer-consent-lock-and-clean-up.md) | Full benchmark: offer, consent, download guard, lock, cancel, clean-up | accepted |
| [H059](entries/H059-full-benchmark-stages-order-measures-and-row-count.md) | Full benchmark: stages, order, measures, failures, row count | accepted |
| [FS03](entries/FS03-crash-record-and-incomplete-reports.md) | Crash record; no automatic re-run; incomplete reports; `abandon` | accepted |
| [8BP8](entries/8BP8-report-file-and-format-1-10-0.md) | Report file: format 1.10.0, built at hand-in, note cleaning, privacy | accepted |
| [5XXN](entries/5XXN-hand-in-relay-and-test-mode.md) | Hand-in: stores, send after view, outbox, retry, relay off, issue form | accepted |
| [D2VX](entries/D2VX-skellytracker-from-the-working-checkout.md) | skellytracker from `../skellytracker`; no pin clone | accepted |
| [7RFY](entries/7RFY-skellycam-checkout-and-its-certify-in-the-start-check.md) | skellycam from `../skellycam`; its certify runs first; freemocap keeps its reports | accepted |
| [SF47](entries/SF47-no-camera-pause.md) | No camera pause in the UI, the state or the client | accepted |
| [2X7F](entries/2X7F-one-camera-backend-in-the-validation-tools.md) | Validation tools: one camera backend; `workload.backend` stays `python` | accepted |
| [R5WP](entries/R5WP-camera-rows-follow-the-skellycam-ui.md) | Camera rows as in the UI of skellycam | accepted |
| [WP3Z](entries/WP3Z-shared-test-media-folder.md) | Shared test media folder, passed to each package | accepted |
| [NG3E](entries/NG3E-user-facing-wording-of-certification.md) | User text: "system", confirmed and reason sentences | accepted |
| [BMA1](entries/BMA1-windows-ml-ep-pack-install-and-remove.md) | Windows ML EP pack: which EPs, Remove, no Repair, texts | accepted |
| [W3V7](entries/W3V7-other-systems-only-through-certify.md) | Other systems only through certify: rule, skill, check tool | accepted |
| [J8XF](entries/J8XF-hands-only-realtime-pipeline.md) | Hands-only realtime pipeline: names, mapping, pairing | accepted |
| [2VH5](entries/2VH5-pr-target-development-and-one-pr-for-the-sidecar-branch.md) | PR target is `development`; the branch `dom/sidecars-pipelines-jpegs` is one PR | accepted |
| [VW2S](entries/VW2S-upright-images-for-calibration-and-tracking-and-no-v2-alpha-takes.md) | Upright images for calibration and tracking in both paths; no v2 alpha takes | accepted |
| [0QFM](entries/0QFM-realtime-reads-by-group-frame-ring-generation-and-close-result.md) | Realtime reads by group frame; ring generation stop; a camera not closed at exit is fatal | accepted |
| [NAN5](entries/NAN5-build-identity-by-the-shared-tree-rule.md) | Facts through skellytracker; SemVer; build identity by the shared tree rule of the kit | accepted |
| [D5NG](entries/D5NG-camera-safety-around-a-check.md) | Camera part of a check: wait for the close, no Detect, a hung camera refuses | accepted |
| [5BZG](entries/5BZG-hand-in-offered-file-network-fallback-first-send-and-public-fork.md) | Hand-in: exact file, issue form after a network failure, first send, fork | accepted |
| [7E3C](entries/7E3C-second-privacy-guard-in-the-report-file.md) | Report file: second privacy guard for names, device ids, home paths, IPv4 | accepted |
| [4ZPY](entries/4ZPY-hand-in-leaves-out-a-refused-report.md) | Hand-in: leave out a refused report; mark only the reports in the file | accepted |
| [S7CX](entries/S7CX-tree-rule-version-2-and-gitignore.md) | Tree rule 2: an untracked `.gitignore` counts; `dist/.gitignore` allowed | accepted |
| [J18H](entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md) | The full agents and ADR kit with `kit_sync.py` and `kit.toml`; five units wait for the owner | accepted |
| [BW3J](entries/BW3J-repo-table-version-2-of-the-tree-rule.md) | Tree rule `[repo]` 2: `benchmarks/` and `current-work-plans/` allowed | accepted |
| [T295](entries/T295-capture-step-times-in-the-pipeline-metrics-window.md) | Capture step times of skellycam in the metrics window; switch follows the window | accepted |
| [2MN9](entries/2MN9-camera-tile-lines-from-the-model-tracker-connections-and-dot-outline.md) | Camera tile: detector lines from `tracker_connections` of the model in the same frame; dot outline | accepted |
| [42TW](entries/42TW-freemocap-ui-takes-the-skellycam-player-as-a-checked-copy.md) | freemocap-ui takes the skellycam player as a checked copy; two players for now | accepted |
| [3C92](entries/3C92-the-server-holds-the-clear-of-the-live-calibration.md) | The server holds the clear of the live calibration; three events end it | accepted |
| [77EQ](entries/77EQ-rtmpose-pipeline-choice-and-the-quick-check-runs-default.md) | RTMPose "Pipeline" choice: Default and High res; the quick check always runs Default | accepted |
| [4YW3](entries/4YW3-model-file-download-from-the-pipeline-row.md) | Model files of the chosen pipeline: row state from the plan, dialog, consent rule, one job, no hold | accepted |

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
