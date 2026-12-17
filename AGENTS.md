# Repository Instructions

<!-- kit:writing-rules -->
All new and changed documentation must use ASD-STE100 Simplified Technical English.
This rule applies to `AGENTS.md`, skills, decision entries and templates.
Use short sentences. Use active voice. Use one instruction per sentence.
Use "must" for a requirement.
Keep technical names, field names, values, formulas, code and YAML unchanged.
<!-- /kit -->

## 1. Purpose

FreeMoCap is a free and open-source markerless motion capture system. This repository is Core. It
holds the Python server in `freemocap/` and the React and Electron desktop UI in `freemocap-ui/`.
Core translates the application settings. It coordinates the cameras (skellycam), Tracker
(skellytracker), Forge (skellyforge), the recording and the transport to the UI.

| Path | Role |
|---|---|
| `AGENTS.md` | The root instructions file for coding agents |
| `CLAUDE.md` | Imports this file. It has no other content. Each `CLAUDE.md` holds only `@AGENTS.md`. Do not put instructions in a `CLAUDE.md` ([ADR-J18H](decisions/entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md)). |
| `decisions/` | Decision log ([`README.md`](decisions/README.md)) and its open work ([`open-work.md`](decisions/open-work.md)) |
| `tools/` | The doc checks: `check_decision_log.py`, `check_links.py`, `check_private_data.py`, `check_ai_attribution.py`, `check_camera_media.py`, `check_line_ends.py`, `check_other_systems.py` and `check_references.py`, and the kit sync `kit_sync.py`. Their tests are in `tools/tests/`. The folder also holds the bootstrap experiment tools. |
| `kit.toml` | The values of this repository for the tools, and the kit commit that it took ([section 4](#4-project-rules)) |
| `plans/` | A local working folder. Git ignores it. |
| `freemocap/` | The Python server and its tests in `freemocap/tests/`. Its [`AGENTS.md`](freemocap/AGENTS.md) holds the rules for the work in it. Its log is in `freemocap/decisions/`. |
| `freemocap-ui/` | The React and Electron desktop UI. Its [`AGENTS.md`](freemocap-ui/AGENTS.md) holds the rules for the work in it. Its log is in `freemocap-ui/decisions/`. |
| `research/` | The research notes, their sources in `research/references.bib` and the log of the module. Its [`AGENTS.md`](research/AGENTS.md) holds the rules of a note. |
| `packages/` | The TypeScript client package `freemocap-client` and the Python package `freemocap-stream` |
| `current-work-plans/` | The data model, the geometry conventions, the transport protocol and the work plans ([plan index](current-work-plans/README.md)) |
| `benchmarks/` | The benchmark results and the [reporting contract](benchmarks/README.md) |
| `freemocap-docs/` | The documentation site |

## 2. Skills

<!-- kit:skills -->
Load the skill that matches the task.
If your agent does not support skills, read the file `.claude/skills/<skill>/SKILL.md`.
The rules in this file also apply.
<!-- /kit -->

| Skill | Use it to |
|---|---|
| [`commit-files`](.claude/skills/commit-files/SKILL.md) | Make a commit, or add a recording, a camera frame, an image or another large file |
| [`change-decision-log`](.claude/skills/change-decision-log/SKILL.md) | Add a decision entry, change a status, absorb or supersede an entry, or move a row of a log |
| [`verify-on-other-systems`](.claude/skills/verify-on-other-systems/SKILL.md) | Get a fact from another system: another OS, or hardware that the system that you work on does not have |
| [`kit-or-local`](.claude/skills/kit-or-local/SKILL.md) | Decide if a change of kit text or of the certify contract stays local or goes to the kit as a request |
| [`ui-style-system`](.agents/skills/ui-style-system/SKILL.md) | Add or change a screen, a component, a CSS file, a colour, an icon, a dialog or a tooltip, or fix a finding of the UI style check |

## 3. Install and Test

Run `uv sync --group dev`.
`[tool.uv.sources]` of `pyproject.toml` names a GitHub branch for each sibling package, and `uv.lock` pins its
commit. A clone of this repository is enough: no sibling checkout is necessary.
A new commit of a sibling reaches this repository only after it is on GitHub and
`uv lock --upgrade-package <name>` moves the lock.
To try a sibling change before its push, point that one source at the local checkout. Do not commit that change.
A sibling session does not rewrite the history of the branch that `[tool.uv.sources]` names.
Do not use a separate clone that holds a pin, for example `../skellytracker-pin`.
The skellytracker line of `[tool.freemocap.workspace.sources]` names the fork of the owner and the branch
`dom/sidecars-pipelines-jpegs` ([ADR-PBD4](decisions/entries/PBD4-sibling-packages-from-their-github-branches.md)).
The `freemocap_blender_addon` lines of `[tool.freemocap.workspace.sources]` and `[tool.uv.sources]` name the fork
of the owner and the branch `dom/mkv-videos` ([ADR-PBD4](decisions/entries/PBD4-sibling-packages-from-their-github-branches.md)).
When `freemocap/freemocap_blender_addon` merges that branch, both go back to that repository
([ADR-Y4J8](decisions/entries/Y4J8-blender-add-on-source-from-the-fork-branch-dom-mkv-videos.md)).
Then run `uv run pre-commit install` once in the clone ([section 8](#8-private-data)).
It installs the pre-commit hooks, the commit-msg hook and the pre-push hook.
Run it again in each clone after `.pre-commit-config.yaml` changes.
Use `uv run` for project commands.
Do not depend on an activated virtual environment.

Run `uv run pytest freemocap/tests -m "not e2e and not slow" -n auto`.
These tests must pass.
Run the `e2e` and `slow` tests serially: add `-p no:xdist`
([ADR-7C82](decisions/entries/7C82-parallel-fast-suite-with-pytest-xdist.md)).
A test that needs reference data that no CI job prepares has the `e2e` marker. It does not skip in the fast tier.
`pyproject.toml` sets `--strict-markers`, a timeout of 120 s for each test and no live log. Add `-o log_cli=true` to
see the live log.
After a change of skellycam or skellytracker, they must pass before a certify run and before a push of freemocap
([ADR-D2VX](decisions/entries/D2VX-skellytracker-from-the-working-checkout.md)).
Run `uv run pytest tools/tests` to run only the doc checks.
The doc checks test the decision log, the relative links, the private-data rule, the other-systems rule, the camera-media
rule, the line ends, the citations, the kit text and the network guard of the Playwright tests.
A run that exports to Blender opens the scene in a Blender window by default.
Set `autoOpenBlendFile` to `false` in a test run that does not need the window.
At the end of a run, close each Blender window that the run opened. Leave all other Blender windows open.
Report each new test failure to the user.
Fix the failures of one root cause in one PR.

## 4. Project Rules

Tracker owns detector recipes, crop rules, keypoint assembly, schemas/connections,
and preset-specific mapping selection. Import its public preset/profile interfaces;
do not define equivalent detector trees or keypoint-selection rules in Core.
Core translates application settings and coordinates cameras, Tracker, Forge,
recording and transport. Distinguish detector keypoints, Tracker mapping rules,
and Forge anatomical landmarks when naming code and describing responsibilities.
Put single-component logic, schemas, detector recipes and their unit tests in the
sub-repository that owns them.
Follow the `AGENTS.md` of the containing workspace for the code comment policy, continuity and skills.

freemocap has no camera backend choice in the UI, the server state, the client contract, the 3D viewport or the
validation tools ([ADR-2X7F](decisions/entries/2X7F-one-camera-backend-in-the-validation-tools.md)).
The camera list has the display-only pause of `@skellycam/cameras`. A pause stops only the draw of the camera tiles.
The cameras, the recording, the realtime pipeline and the 3D viewport go on.
The server state, the client contract, the 3D viewport and the validation tools have no camera pause
([ADR-RS8B](decisions/entries/RS8B-freemocap-takes-the-camera-screens-of-skellycam-cameras.md)).
The pause of a recording in playback, of the log and metrics views and of the realtime calibration stays.

Start each design or review of code that moves camera frames with its copy count: the number of payload copies of
one frame for each camera, before and after the change. The target is zero ([open work](decisions/open-work.md)).

Do not change code that your task does not need.

### UI style

The UI uses one style system: the tokens in `styles/color.css` and the shared components of the package
`@skellycam/style`, and one type scale and corner scale.
SkellyCam holds the source. freemocap-ui links the package from `../skellycam/skellycam-ui/packages/style`.
A change of the shared style goes to `../skellycam/skellycam-ui/packages/` first
([ADR-9KFC](decisions/entries/9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md)).
Load the skill [`ui-style-system`](.agents/skills/ui-style-system/SKILL.md) before you change the UI.
Use a shared component or class when one does the job. When it does not, extend it. Do not make a
new variant in a screen.
Do not write a literal colour, a ramp token, a z-index number or a size off the scale outside the
token files.
`tools/check_ui_style.py` checks these rules. The pre-commit hook runs it on the files of the
commit, and an agent hook (`tools/ui_style_hook.py`) runs it after each UI edit. Git does not
track `.claude/settings.json`, so each checkout adds the hook entry that the header of
`tools/ui_style_hook.py` gives; another agent can run the same command after each edit. A file fails when
it has more findings than the baseline `freemocap-ui/ui-style-baseline.json`. Do not raise the
baseline without the agreement of the user and a decision entry.
The UI rules of [`freemocap-ui/AGENTS.md`](freemocap-ui/AGENTS.md#ui-rules) name the parts.
This text is staged as the kit unit "UI style" and moves into a kit block when the kit takes it.

<!-- kit:kit-text -->
Some text of this repository comes from the agents and ADR kit of freemocap/project. This is each
file and each block that `kit.toml` lists in `[kit.hashes]`. A block is the text between the lines
`<!-- kit:<name> -->` and `<!-- /kit -->`. Do not delete the marker lines.
`uv run pytest tools/tests` runs `tools/kit_sync.py check`. It fails when such a text is not the
kit text.
To change such a text, add a decision entry, change the text, and run
`uv run python tools/kit_sync.py propose`. It writes the change into the kit checkout in
`../project`. The kit change then needs its own PR to freemocap/project. Its commit subject cites
the entry of this repository.
To take a newer kit, run `uv run python tools/kit_sync.py pull`. Put the kit commit in the body of
the commit that takes it.
<!-- /kit -->
To decide a rule of a kit or of the certify contract, read only this repository and the text of its
owner. Do not read another repository. Send a request to the owner.

<!-- kit:line-ends -->
Each text file uses LF line ends, on each system. The kit block of `.gitattributes` makes git
write LF, also when `core.autocrlf` is set. Do not change that block.
`tools/check_line_ends.py` fails a commit and CI when the index holds a CRLF line end.
To repair the index, run `git add --renormalize .` and commit the result by itself.
<!-- /kit -->

### Recover the current task

At milestones, preserve the task objective, user corrections, architectural
decisions and reasons, existing interfaces, exact checkout, tests actually run,
and next action in the task's checkpoint. Include a short reading list with paths
and the question each source answers. Keep the approved plan and approval state.

After compaction or handoff, reread that checkpoint and the relevant ownership
guidance before editing. Select only the sources needed for the next action:

- Data meaning: [ontology](current-work-plans/01-data-model/ontology.md).
- Geometry boundaries: [conventions](current-work-plans/00-foundation/conventions.md).
- Dense arrays and identity ordering: [tensor contract](current-work-plans/01-data-model/tensor-contract.md).
- Tracking integration: [composition integration](TRACKER_COMPOSITION_INTEGRATION.md).
- Recording/provenance: [recording contract](RECORDING_CONTRACT.md).
- Strategy: the checkpoint's named plan, located through the
  [plan index](current-work-plans/README.md); distinguish proposals from implementation.

Inspect the relevant diff and existing public interfaces before adding behavior.
Core owns a change only when it inherently coordinates multiple subrepositories.
Missing summary context is a reason to search, not to recreate component logic.
Continue authorized work once purpose, ownership and validation are clear; ask
only when consequential intent remains unresolved after targeted inspection.
Preserve unrelated work and follow the workspace Git authorization and repository-scope policy
([section 6](#6-git-rules)).

### Self-describing transport is an intentional invariant

**Stable controls and recovery are part of this invariant.** Before modifying UI
actions, startup, errors, or reconnect behavior, read “Client recovery and stable
controls” in `current-work-plans/03-transport/message-protocol.md`.
The server sends messages and the client reconciles to their current observations.
Never turn historical client errors into button labels, disabled actions, saved
retry commands, or gates on subsequent requests. “Real-time processing” keeps its
label through failure and reconnect. Server restart must recover through fresh
messages without a page refresh. Test the actual control after failure, new
settings, restart, and late completion of an obsolete request.

Every message must remain independently interpretable. Repeated metadata and its
bandwidth cost are accepted to prevent server/client state mismatch. Preserve this
strategy and the existing mechanisms that handle repetition efficiently; do not
propose state-dependent or delta-only messages during unrelated feature work.

Before changing or assessing transport/visualization cost, read
`current-work-plans/03-transport/message-protocol.md` for the rationale, then trace:

- `freemocap/core/streaming/message_composer.py` and `message_model.py`: static
  composition and self-contained encoding.
- `freemocap/api/websocket/frame_relay.py`: actual frame delivery.
- `freemocap-ui/src/services/server/transport/cbor-codec.ts` and
  `TransportService.ts` and `snapshot-equality.ts`: connection-owned validation,
  reconciliation, and identity reuse (tested in `receive-reuse.test.ts` and
  `snapshot-reconciliation.test.ts`).
- `freemocap-ui/src/components/viewport3d/ThreeJsCanvas.tsx` and
  `viewport-frame-transfer.ts`: change-driven static subscriptions and reusable
  frame-sized numerical transfers.

Check the associated tests and current strategy before suggesting alternatives.
Distinguish wire repetition from repeated construction, validation, preparation,
or worker transfer. Correct agent-authored constraints that contradict these
established decisions without asking the owner to approve the architecture again.

### Other systems only through certify

<!-- kit:other-systems -->
You can test only on the system that you work on. You can reach each other system only through the
self-test of the project and its report. Another system is another OS, or hardware that the system
that you work on does not have.
When you cannot verify a fact on the system that you work on, do not write a script or a manual
step for a person to run on another system. Add a check to the self-test.
Sections 5.5 and 5.6 of `report-format.md` of the skellycertify repository tell how to add a check,
when a check can exist, and its level.
Mark the fact "not verified" until a report gives its result.
The one exception is a CI runner with no device. It can still run the checks that need no device.
Load the skill [`verify-on-other-systems`](.claude/skills/verify-on-other-systems/SKILL.md) for
this work.
<!-- /kit -->

The self-test is `freemocap.certify(level)` (`freemocap/certification.py`). Its docstring names the
checks. Mark a fact not verified with `[NV]`.
The pre-commit hook runs `tools/check_other_systems.py` on the files that the commit adds, and
`uv run pytest tools/tests` and CI run it on each tracked file. It gives the same result on each
system. It refuses a script outside the product code that names or guards for any system, unless
one of its first 5 lines is the comment `script-purpose: <kind> ...`. The kinds are
`certify-check <name>`, `local-study (<what>)`, `tool (<what>)` and `ci (<workflow>)` (see its
docstring). `<name>` must match a check name of the list `specs/certify-checks.yaml`. If the check is not
there, add it first (see the skill). The result of a `local-study` is a fact about the system of its
author only. Mark it not verified for each other system.
The refusal line of the tool says "see AGENTS.md, Project Rules". In this file, the rule is under
this heading.
The rule, the skill and the check come from
[ADR-W3V7](decisions/entries/W3V7-other-systems-only-through-certify.md).

### Human-requested tests and benchmarks

When a human requests tests or benchmarks, report measured results directly in
chat, during long runs and in the final response. Lead with matched cross-machine
comparisons when available, then explain costs in processing order using small
phase-specific tables. Pair ms/frame with FPS; separate one-time startup costs.
Never compare inference FPS to whole-run FPS or dump a flat list of internal
metrics. Model camera reports on SkellyCam's recording context, frame timing,
processing breakdown and quality statistics. Include repetitions/ranges, actual
providers and failures. Embed a comparison plot when plotting is available.
Completion requires in-chat tables plus persisted JSON and a readable report;
follow [the reporting contract](benchmarks/README.md#human-facing-run-report).

## 5. Decision Log

<!-- kit:decision-log -->
Read [`decisions/README.md`](decisions/README.md) and
[`open-work.md`](decisions/open-work.md) before you change code, a normative document, a workflow or these instructions.
For a task in a module with a log, also read the `decisions/README.md` and the
`decisions/open-work.md` of that module. The `AGENTS.md` of the module links to its log.
An entry goes in the log of a module only when each file that its Decision section names or
changes is in that module.
All other entries go in the root log, also each case that you cannot decide.
A new module log needs the approval of the user. The PR that adds it also adds its folder to
`module_logs` in the table `[check_decision_log]` of `kit.toml`.
Each log has a `README.md` with an Active table, a Proposed table and `## Open work`, an
`evidence.md` with the Evidence table, a `historical.md`, an `open-work.md` and its entry files in
`entries/`. The Rules and `template.md` are only in the root log.
All logs have one ID space. Do not add a module name to an ID.
When the scope of a module entry grows to more than one module, a new root entry supersedes it.
A tool is code that a test, a hook, a CI job, a skill or a workflow step runs, or code that writes a
tracked file. It is in the root `tools/`, also when only one module uses it. The one exception is a
tool that imports the product: it is in the product package. A tool has tests.
No file in `tools/` imports the product, also in a repo that skips `doc-checks.yml`.
The doc checks in CI install only the dev group.
`tools/tests/test_tools_import_no_product.py` checks this rule.
A script made the evidence for an entry or did its one-off job, and the entry names it. It is in
`scripts/` of the log that holds the entry. Its own tests, if any, are in `scripts/tests/`.
A script does not change after its entry is decided. When a step starts to run it, move it to
`tools/`, or to the product package when it imports the product, and add a test.
The [Rules](decisions/README.md#rules) of the index give the rules for reading a log.
Before you add or change an entry, a status or a row of a table, load the skill
[`change-decision-log`](.claude/skills/change-decision-log/SKILL.md). It gives the allowed edits, the status changes and
the other rules for a change that no tool checks. `tools/check_decision_log.py` checks the tables, the IDs and the
limits.
Add one entry for each new decision or measurement.
Get its ID from `uv run python tools/check_decision_log.py --new`.
End each commit subject that adds or changes an entry with `(ADR-<ID>)`.
Cite each entry as a Markdown link with `ADR-<ID>` as the link text, in upper case, for example
[ADR-J18H](decisions/entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md).
This rule applies to each text that you write: a tracked file, a plan, a PR body and a reply to the
user. In a reply or a plan, the path is relative to the repository root or to the file.
A commit message cannot hold a working link. In the commit body, write `ADR-<ID>` with no link.
Cite an entry of another repository with the repository name and `ADR-<ID>`. Also link it with a
full-SHA permalink when the entry is on the default branch of that repository
(see the [Rules](.claude/skills/change-decision-log/SKILL.md#rules)).
<!-- /kit -->

skellytracker and skellycertify use the same decision-log rules.
Each repository keeps its own copy of the rules and of the tools.
Do not import a file, a test or a tool from another repository.
The exceptions are the packages `@skellycam/style`, `@skellycam/player` and `@skellycam/cameras`. freemocap-ui links
them from `../skellycam/skellycam-ui/packages/`
([ADR-9KFC](decisions/entries/9KFC-skellycam-owns-four-shared-packages-that-freemocap-imports.md),
[ADR-RS8B](decisions/entries/RS8B-freemocap-takes-the-camera-screens-of-skellycam-cameras.md)).
A change of the shared style, player or camera screens goes to `../skellycam/skellycam-ui/packages/` first.
In the other direction, skellycam takes a checked copy of the two certify folders `freemocap/certify_app/` and
`freemocap-ui/src/certify-app/` of freemocap. This copy is an exception in the rules of skellycam. freemocap owns the
original and keeps only the boundary tests of the folders
([ADR-3EPR](decisions/entries/3EPR-shared-certify-folders-that-skellycam-copies.md)).
A change of the rules needs one PR in each repository.
Cite the mirror entry of the other repository, for example skellycertify ADR-0001 or
skellytracker ADR-2XW6.

<!-- kit:sources -->
Cite each source in the form of its kind:

- An external document, for example a paper, a vendor page, a docs page, a README, a licence or a
  model card: a citation marker and an entry in a bibliography file.
  [`CITATIONS.md`](CITATIONS.md) gives the form of a marker and of an entry.
- A measurement: the decision entry that holds it.
- Code: a permalink that pins a full commit SHA.

Keep the evidence of a measurement in this form:

- Track the script that made the measurement in `scripts/` of the log of its entry, in the commit
  of the entry. Remove private data from the script first. Do not decide an entry on a script that
  git does not track.
- Do not track the raw output of a run, for example logs, arrays and dumps. Keep it outside git.
  Delete it when the entry is decided.
- Write the numbers that the entry uses in the entry, or in a file in `evidence/` of its log. Give
  the tool and its version, the command, the number of runs and the spread.
- When a run cannot be made again, for example because the hardware or the data is gone, say so in
  the entry. Then a small summary file in `evidence/` replaces a new run.
- Do not change a decided entry that says that its script was not kept. Before a new decision uses
  its numbers, make the run again with a tracked script, in a new entry.

`references.bib` in the repository root and each decision log outside `research/` hold only the
source of a published or decided thing.
Research-only work goes in `research/`: its note, and its sources in `research/references.bib`.
Only a file under `research/` cites an entry of `research/references.bib`.
A key is in one of the two bibliography files only.
When the work of a research note is decided, move its sources to `references.bib` in the commit of
the decision entry. Keep each key.
`research/` is a module. Its `AGENTS.md` gives the rules of a research note. Its decision log is in
`research/decisions/`.
`uv run pytest tools/tests` checks the markers and the two bibliography files.
<!-- /kit -->

## 6. Git Rules

- Follow the containing workspace's ownership and Git authorization rules.
- The owner authorizes staging and commits for task-related cleanup and integration.
- A commit message must be one sentence or shorter. It must not contain an agent name.
<!-- kit:plans-folder -->
- `plans/` is a local working folder. Git ignores it. Do not commit it. Do not cite or link to
  `plans/`, or cite the content of a plan
  ([ADR-J18H](decisions/entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md)).
  <!-- /kit -->
  <!-- kit:push-and-attribution -->
- Do not push to a git remote without the approval of the user. One approval for a PR covers its
  push, its draft PR and its description.
- Ask the user before any other action that is visible outside this machine, for example a PR
  comment, a later change to a PR description, a change of a draft PR to ready, a release or a
  published image. A force-push is a new push. It needs its own approval.
- Do not add AI attribution, for example a `Co-Authored-By:` trailer, to a commit or a PR. This
  rule overrides a default of a tool or a harness that adds attribution.
  <!-- /kit -->
- Open each PR against the branch `development` of `freemocap/freemocap`.
  The secret scan `.github/workflows/secrets.yml` checks each PR to `development`
  ([ADR-2VH5](decisions/entries/2VH5-pr-target-development-and-one-pr-for-the-sidecar-branch.md)).
- Put one kind of change in each new PR: "code", "docs" or "CI". The one exception is the branch
  `dom/sidecars-pipelines-jpegs`. It is one PR.

## 7. Tool Calls

<!-- kit:tool-calls -->
Before a tool call that needs user permission, write a one-line summary of the call.
The summary must tell what the call does and what it changes.
Write the summary in the message text, not only in the tool description.
<!-- /kit -->

## 8. Private Data

<!-- kit:private-data -->
This repository is public, or it can become public. Git history is permanent
([ADR-J18H](decisions/entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md)).
Do not write these in a tracked file, a commit message or a PR body:

- a credential, a token, a password or a private key;
- an absolute path in a user folder;
- a hostname or a user name in prose;
- an email address that is not on the allowlist of `tools/check_private_data.py` and `kit.toml`;
- a private URL or a private IP address;
- a raw dump of `env`, `pip list`, `nvidia-smi` or `docker inspect`.

Do not commit a camera recording (video or audio) or a camera frame (a still image or a raw frame
from a camera). These files are large, and they can contain private information. The one exception
is a golden reference file: its path starts with an item of `golden_paths` in the table
`[check_camera_media]` of `kit.toml`. Load the [`commit-files`](.claude/skills/commit-files/SKILL.md)
skill before each commit.

- A screenshot that shows a camera image is a camera frame. A chart, a diagram or a UI screenshot
  that shows no camera image is not a camera frame.
- A results folder can hold summaries, for example JSON, CSV and Markdown files. It must not hold
  the media. Keep large media outside the repository.
- To show a camera frame to the user, give its local path. Do not commit the frame.

- Use paths relative to the repository, for example `../skellytracker/`.
- Give a measurement as a summary with its tool and its version.
- A report field or a test fake can contain a hostname.
- Text from `plans/` must obey these rules before it goes into a tracked file.
- To also block a hostname or a user name, put it in `.private-terms` in the repository root. Git
  ignores that file. Do not commit it.
- If you find private data in a tracked file, remove it with a redaction edit. Then tell the user,
  because git history keeps the data. Also revoke a leaked credential.
- The pre-commit hook runs `gitleaks`, `tools/check_private_data.py` and
  `tools/check_camera_media.py` on the files of the commit. CI runs `gitleaks` on each push and PR.
  `uv run pytest tools/tests` and CI run `tools/check_private_data.py` on each file of the
  repository. `.gitleaks.toml` holds the reviewed false positives.
- The commit-msg hook warns about AI attribution. If you are an AI agent and you see
  this warning, tell the user.
- Turn on secret scanning and push protection for a private repository on the day that it becomes
  public.
<!-- /kit -->
