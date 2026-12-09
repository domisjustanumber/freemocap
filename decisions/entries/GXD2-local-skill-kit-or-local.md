# GXD2 — A local skill `kit-or-local` decides if a change stays local or goes to the kit as a request

**Status:** absorbed into [AGENTS.md#2-skills](../../AGENTS.md#2-skills),
[.claude/skills/kit-or-local/SKILL.md#two-places-only](../../.claude/skills/kit-or-local/SKILL.md#two-places-only),
[.claude/skills/kit-or-local/SKILL.md#steps](../../.claude/skills/kit-or-local/SKILL.md#steps),
2026-12-09 (absorb at landing; PR: pending). It was accepted on 2026-12-09 (owner).

## Decision

1. **Skill.** The local skill [`kit-or-local`](../../.claude/skills/kit-or-local/SKILL.md) tells an
   agent if a change of the agents and ADR kit or of the certify contract stays local or goes to the
   kit as a request. A request adds, rewords or removes a text. The skill gives the steps, the
   tests, the quality gates and the form of the request line. Its row is in the Skills table of
   [`AGENTS.md`](../../AGENTS.md#2-skills).
2. **Two places only.** An agent reads only this repository and the kit checkout at the newest kit
   commit. For the certify contract, it reads only this repository and the part of the contract that
   applies. It does not read, test or collect cases from another repository to decide a kit rule.
   The kit maintainer, or the contract owner, decides if a change is good for each user.
3. **Local first.** The skill is local text, not kit text. This repository uses it for its own kit
   requests first. It goes to the kit as a request only after that use
   ([open work](../open-work.md)).

## Reason

- The owner wants the kit to stay the best practice for each repository that uses it, and to get
  requests that add a useful feature, reword a rule for clarity or brevity, or remove an unnecessary
  rule to keep its size small.
- The owner's rule: "there must be a strict this repo <> the kit link, no cross-repo owner searching
  must happen for kit rules, else this will turn into a mess."
- Real cases of this repository gave the steps: a fault that a newer kit commit already fixed (the
  doc-checks workflow, taken in commit `1324c6d3`), a setting that would copy the check names that
  the certify contract gives to each package, and the judgment word "useful" in the citation rule of
  [`AGENTS.md`](../../AGENTS.md#external-sources-and-citations).

## Alternatives rejected

- A kit skill now. The owner wants it used on the requests of this repository before it goes to the
  kit.
- A rule in `AGENTS.md`. The procedure is longer than three sentences, and agents read each sentence
  of `AGENTS.md` on each task.

## Open work

See [open-work.md](../open-work.md).
