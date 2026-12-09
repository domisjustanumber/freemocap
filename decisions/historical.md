# Decision log: historical entries

<!-- kit:historical-intro -->
These entries are `rejected`, `superseded by XXXX`, `absorbed into <path>#<anchor>`,
`evidence; used by XXXX`, `evidence; replaced by XXXX` or `done`. They are not in the read path. Read an entry here only to find
the reason for a decision. The [index](README.md) has the Active and Proposed entries and the
[Rules](README.md#rules).
<!-- /kit -->

### Historical

| # | Decision | Status |
|---|----------|--------|
| [J18H](entries/J18H-kit-adoption-with-kit-sync-and-kit-toml.md) | The full agents and ADR kit with `kit_sync.py` and `kit.toml`; five units wait for the owner | absorbed into [AGENTS.md#1-purpose](../AGENTS.md#1-purpose), [AGENTS.md#2-skills](../AGENTS.md#2-skills), [AGENTS.md#4-project-rules](../AGENTS.md#4-project-rules), [AGENTS.md#5-decision-log](../AGENTS.md#5-decision-log), [AGENTS.md#6-git-rules](../AGENTS.md#6-git-rules), [AGENTS.md#8-private-data](../AGENTS.md#8-private-data), [decisions/README.md#rules](README.md#rules), [.claude/skills/change-decision-log/SKILL.md#rules](../.claude/skills/change-decision-log/SKILL.md#rules), [tools/kit_sync.py](../tools/kit_sync.py), [tools/check_line_ends.py](../tools/check_line_ends.py), [tools/check_decision_log.py](../tools/check_decision_log.py), [tools/check_links.py](../tools/check_links.py), [tools/tests/test_repo_values.py](../tools/tests/test_repo_values.py) |
| [2VH5](entries/2VH5-pr-target-development-and-one-pr-for-the-sidecar-branch.md) | PR target is `development`; the branch `dom/sidecars-pipelines-jpegs` is one PR | absorbed into [AGENTS.md#6-git-rules](../AGENTS.md#6-git-rules) |
| [W3V7](entries/W3V7-other-systems-only-through-certify.md) | Other systems only through certify: rule, skill, check tool | absorbed into [AGENTS.md#other-systems-only-through-certify](../AGENTS.md#other-systems-only-through-certify), [AGENTS.md#5-decision-log](../AGENTS.md#5-decision-log), [.claude/skills/verify-on-other-systems/SKILL.md#steps](../.claude/skills/verify-on-other-systems/SKILL.md#steps), [tools/check_other_systems.py](../tools/check_other_systems.py), [tools/tests/test_other_systems.py](../tools/tests/test_other_systems.py) |
| [FYW1](entries/FYW1-rtmpose-pipeline-choice-default-and-high-res.md) | RTMPose "Pipeline" choice: Default and High res, each one skellytracker pipeline key; old model names ignored | superseded by 77EQ |
| [HMA1](entries/HMA1-the-pipeline-file-of-skellytracker-sets-the-whole-body-model.md) | The skellytracker pipeline file sets the whole-body model; no model choice; old names ignored | superseded by FYW1 |
| [7QDQ](entries/7QDQ-skellycam-from-the-integration-checkout.md) | skellycam comes from the working checkout `../skellycam`; no certify run until both packages are ready | superseded by 7RFY |
| [WKC0](entries/WKC0-quick-level-budget-and-session-checks.md) | Level quick: 2 minutes in all, 25 s for freemocap, session checks, realtime check in a fresh copy | superseded by 6YY0 |
| [1S0R](entries/1S0R-quick-level-run-times-evidence.md) | Run times of level quick on the dev system: freemocap 18.8 to 20.2 s with both session checks, skellytracker 24.5 s | evidence; used by WKC0 |
| [G28R](entries/G28R-full-benchmark-run-times-evidence.md) | Full benchmark run times: 300 frames give about 40 s for each CPU pair; freemocap part about 146 s | evidence; used by HT08 |
| [HT08](entries/HT08-full-benchmark-stages-order-measures-and-rows.md) | Full benchmark: pair order, sample recording, 300 frames, measures, Blender, reported-only failures, rows | superseded by H059 |
| [GZ9H](entries/GZ9H-report-file-and-format-1-6-0.md) | Report file: format 1.6.0, built at hand-in, components, test media, note cleaning, privacy | superseded by 8BP8 |
| [X2KK](entries/X2KK-skellytracker-pin-in-a-separate-clone.md) | skellytracker pin: the clone `../skellytracker-pin`; when and how to move it | superseded by D2VX |
| [H3ZJ](entries/H3ZJ-onnx-runtime-hardware-facts-and-build-identity.md) | ONNX Runtime and hardware facts through skellytracker; SemVer version; build commit; UTF-8 output | superseded by FJ53 |
| [FJ53](entries/FJ53-build-identity-from-git-in-a-source-checkout.md) | Facts through skellytracker; SemVer; build identity from git; untracked files do not count | superseded by NAN5 |
| [44ZC](entries/44ZC-stop-and-cancel-times-evidence.md) | Shutdown, cancel and stop times; a kill left unclean-exit markers, a 1.5 s stop grace leaves none | evidence; used by FS1H |
| [0001](entries/0001-decision-log-agents-md-and-private-data.md) | Decision log rules; `AGENTS.md` instructions; local `plans/`; no private data | superseded by J18H |
| [42TW](entries/42TW-freemocap-ui-takes-the-skellycam-player-as-a-checked-copy.md) | freemocap-ui takes the skellycam player as a checked copy; two players for now | absorbed into [AGENTS.md#5-decision-log](../AGENTS.md#5-decision-log), [freemocap-ui/AGENTS.md#module-rules](../freemocap-ui/AGENTS.md#module-rules), [tools/player_copy.py](../tools/player_copy.py), [tools/tests/test_player_copy.py](../tools/tests/test_player_copy.py) |
| [D2VX](entries/D2VX-skellytracker-from-the-working-checkout.md) | skellytracker from `../skellytracker`; no pin clone | absorbed into [AGENTS.md#3-install-and-test](../AGENTS.md#3-install-and-test) |
| [T295](entries/T295-capture-step-times-in-the-pipeline-metrics-window.md) | Capture step times of skellycam in the metrics window; switch follows the window | absorbed into [current-work-plans/03-transport/message-protocol.md#kinds-flat-split-by-source](../current-work-plans/03-transport/message-protocol.md#kinds-flat-split-by-source) |
