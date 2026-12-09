# GXD2 — A local skill `kit-or-local` decides if a change stays local or goes to the kit as a request

**Status:** absorbed into [AGENTS.md#2-skills](../../AGENTS.md#2-skills),
[AGENTS.md#4-project-rules](../../AGENTS.md#4-project-rules),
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
4. **One sentence in `AGENTS.md`.** [Section 4](../../AGENTS.md#4-project-rules) of `AGENTS.md` states item 2 in one
   sentence, after the kit-text paragraph: "To decide a rule of a kit or of the certify contract, read only this
   repository and the text of its owner. Do not read another repository. Send a request to the owner." The
   procedure is in the skill.

## Reason

- The owner wants the kit to stay the best practice for each repository that uses it, and to get
  requests that add a useful feature, reword a rule for clarity or brevity, or remove an unnecessary
  rule to keep its size small.
- The owner's rule: "there must be a strict this repo <> the kit link, no cross-repo owner searching
  must happen for kit rules, else this will turn into a mess."
- Real cases of this repository gave the steps: a fault that a newer kit commit already fixed (the
  doc-checks workflow, taken in commit `1324c6d3`), a setting that would copy the check names that
  the certify contract gives to each package, and the judgment word "useful" in the old citation rule of
  `AGENTS.md` ("Preserve useful background references").

## Alternatives rejected

- A kit skill now. The owner wants it used on the requests of this repository before it goes to the
  kit.
- The full procedure in `AGENTS.md`. It is longer than three sentences, and agents read each sentence
  of `AGENTS.md` on each task. Only the rule of item 2 is there.

## Open work

See [open-work.md](../open-work.md).
