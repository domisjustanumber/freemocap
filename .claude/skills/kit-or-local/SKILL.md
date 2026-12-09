---
name: kit-or-local
description: Use this skill before you add, reword or remove a text that came from the kit or the certify contract, before you write a local workaround for a fault of such a text, before you add a general rule that other repositories can use, and when the kit asks whether a kit change works in this repository.
---

# Kit or local

This skill uses ASD-STE100 Simplified Technical English.
The kit-text rules of [`AGENTS.md`](../../../AGENTS.md#4-project-rules) also apply.
The kit must stay the best practice for each repository that uses it. This skill tells which change
stays local and which change goes to the kit as a request.

## Two places only

- Read only this repository and the kit checkout that `tools/kit_sync.py` finds, at the newest kit
  commit. For the certify contract, read only this repository and the part of `report-format.md`
  that applies.
- Do not read another repository to decide a kit rule. Do not test a proposal on its files, and do
  not collect cases from it.
- You do not have to prove that other repositories need the change. Give the evidence of this
  repository. The kit, or the contract owner, decides for the others.

## Steps

1. Read the kit at its newest text. `uv run python tools/kit_sync.py check` prints a note when the
   kit has a newer text. In the kit checkout, run `git fetch`. Read the log from the commit in
   `[kit]` of `kit.toml` to the remote head, the open branches and the `## Requests` list of
   `agents-and-adr-process/decisions/open-work.md`.
   - The kit already fixed the fault: run `pull`, delete the local workaround and propose nothing.
   - A kit rule did not prevent the fault: request a reword of that rule, with the evidence of the
     fault. Do not add a local rule next to it.
   - The kit or a contract has a grammar, a list or a format for the subject: use it. Do not propose
     a setting that holds a copy of data that another file owns.
2. Choose the place by the first true test. Use only the knowledge of this repository.
   - True only here (a path, a name, a product rule of this repository): local text.
   - A general rule with a value of this repository that no other file owns: the rule goes to the
     kit, and the value goes in `[values]` of `kit.toml`.
   - It can be useful to others, or you are not sure: keep it local if the task needs it now, and
     send a request.
3. Give the request one kind, and apply its test.
   - Add: it prevents a fault that this repository had, or it removes a manual step. A tool check is
     better than a text rule.
   - Reword: it is shorter, or it removes a doubt that caused an error here. It changes no rule.
   - Remove: a tool checks the rule, its stated condition is gone, or this repository never used it.
     Use proof from this repository and the kit only. The kit confirms for the others.
4. Apply the quality gates before a request.
   - A rule with a judgment word, for example "useful", "large" or "stale", needs a testable
     definition. Make it from the real cases of this repository.
   - Name the fault that each sentence prevents.
   - When nobody here uses the premise of a rule, remove the rule locally after the user agrees.
   - A weaker check now and the full check later is a staged change. Report it as staged.
   - Agents read each sentence of `AGENTS.md` on each task. An addition there is three sentences or
     fewer. Put a longer procedure in a skill and a check in a tool.
5. Make the change.
   - Add a decision entry in this repository.
   - Make the local change, or change the kit text and run `uv run python tools/kit_sync.py propose`.
     It writes only into the kit checkout.
   - In the same kit change, write the request line under `## Requests` in
     `agents-and-adr-process/decisions/open-work.md`. If the heading is not there, add it.
   - The request line gives the fault with a path, a commit or a test output of this repository, the
     proposed text, the kind and the size, what this repository does until the kit answers, and
     "not assessed for other repositories".
   - A PR to the kit needs the approval of the user.
   - For the certify contract, send the request to its owner as section 5.5 of `report-format.md`
     tells. Do not edit the contract.
6. When the kit asks whether a proposed kit change works in this repository, test it here. Answer for
   this repository only.

## Examples

- Already fixed: the local doc-checks workflow ran pytest with `--no-project`, because CI has no
  sibling checkouts. A newer kit commit installs `uv.lock` with `--frozen`. The fix was `pull`, and
  the local workaround went away.
- A copy of data that another file owns: a `kit.toml` list of check-name parts was proposed. The
  certify contract says that each package keeps one list of its check names. The request went to
  the contract owner.
- A judgment word: the citation rule "keep useful background entries" needs a testable definition,
  made from the real entries of this repository, before any request.
