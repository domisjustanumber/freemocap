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
| [D3Z6](entries/D3Z6-one-ui-style-system-with-a-ratchet-check.md) | One UI style system for FreeMoCap and SkellyCam, with a ratchet check | accepted |
| [PY97](entries/PY97-repair-of-the-minimal-installer-build.md) | Repair of the minimal installer build, with a start test of the frozen server | accepted |
| [22S3](entries/22S3-snap-and-flatpak-of-the-linux-installers.md) | A snap and a Flatpak of the Linux installers, built from the unpacked app | accepted |
| [VM15](entries/VM15-blender-hand-off-of-the-snap-and-the-flatpak.md) | Blender hand-off, update notice and camera notice of the snap and the Flatpak | accepted |
| [WH3F](entries/WH3F-installer-signing-only-in-the-freemocap-repository.md) | Installer signing only in the FreeMoCap repository | accepted |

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
