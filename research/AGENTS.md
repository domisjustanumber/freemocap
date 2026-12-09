# Instructions for `research/`

The root `AGENTS.md` also applies: [root `AGENTS.md`](../AGENTS.md).
This file holds only the rules for the work in this module.
Section 5 of the root `AGENTS.md` gives the rules of the sources and of the two bibliography files:
[section 5](../AGENTS.md#5-decision-log).

## Decision log

This module has its own decision log: [`decisions/README.md`](decisions/README.md).
The Rules of the root log apply to it: [root Rules](../decisions/README.md#rules).
To write an entry, use the root template [`template.md`](../decisions/template.md).

- Put an entry in this log only when each file that its Decision section names or changes is in
  this module. Its file goes in `decisions/entries/`.
- Put all other entries in the root log [`decisions/`](../decisions/README.md). An entry for two or more modules goes
  there.
- Before you change a file in this module, read the root [`decisions/README.md`](../decisions/README.md) and the root
  [`decisions/open-work.md`](../decisions/open-work.md).
- Then read [`decisions/README.md`](decisions/README.md) and
  [`decisions/open-work.md`](decisions/open-work.md) of this module.
- Then read the Active entries of both logs that apply to your task.

Tools are in the root `tools/`. Scripts are in `scripts/` of the log that holds their entry.

## Research notes

A research note records what is known about a subject that the project examined and did not build,
so that a later worker can continue the work.
A research note is not a decision. It changes no rule.

- Write each note in the form of [`README.md`](README.md#the-form-of-a-note).
- A measured fact is in a decision entry. A note cites the entry. A note does not copy a measured
  number without its entry.
- A measurement of research-only work goes in this log, with its script.
- Put the entry of each source of research-only work in [`references.bib`](references.bib) of this
  folder.
- When the work of a note is built or is refused, write a decision entry. Then change the status
  line of the note to cite that entry.
- Add a row for each note to the table [Notes](README.md#notes).
- `skipped_folders` of `[check_references]` in `kit.toml` must hold `research`, because
  `tools/check_references.py` reads only the root `references.bib`.
