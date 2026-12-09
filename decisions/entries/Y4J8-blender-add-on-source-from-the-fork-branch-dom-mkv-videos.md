# Y4J8 — The published source of the Blender add-on is the fork branch `dom/mkv-videos`

**Status:** absorbed into [AGENTS.md#3-install-and-test](../../AGENTS.md#3-install-and-test), 2026-12-09
(PR: pending). It was accepted on 2026-12-09 (owner).

## Decision

The agent asked: "Published source of the add-on: point that line at your fork and the branch `dom/mkv-videos`, as
the skellytracker line already does for its fork?" The owner answered "yes".

1. **Metadata.** The `freemocap_blender_addon` line under `[tool.freemocap.workspace.sources]` of `pyproject.toml`
   names `https://github.com/domisjustanumber/freemocap_blender_addon` and the branch `dom/mkv-videos`.
2. **Clone command.** The clone command of the add-on in `README.md` names the same fork and branch.
3. **Local path.** The `[tool.uv.sources]` line of the add-on does not change. It stays the editable path
   `../freemocap_blender_addon`.
4. **Return.** When `freemocap/freemocap_blender_addon` merges the branch, the line and the clone command go back to
   that repository.

## Reason

- freemocap writes only an annotated MKV for a take
  ([ADR-JN12](../../freemocap/decisions/entries/JN12-annotated-take-videos-in-mjpeg-mkv.md)). The upstream add-on
  loads only `.mp4` videos.
- The fork branch adds two commits: `a11ab3b` (the add-on finds `.mkv` videos as well as `.mp4`) and `de3bc5a`
  (video planes and capture camera clips of a take through its recording manifest).

## Consequences

- `tools/checkout_ci_dependencies.py` reads this line. CI now clones the fork branch.
- The fork branch starts from the upstream branch `sfn26` at `aefde7d`, not from `development`. The difference
  between `sfn26` and `development` of the upstream add-on is not known [NV].

## Evidence

- On 2026-12-09, the fork branch `dom/mkv-videos` was at `de3bc5a`. The local checkout `../freemocap_blender_addon`
  was on that branch at that commit.

## Alternatives rejected

- **Keep the upstream `development` branch.** It loads no `.mkv` video, so the add-on finds no video of a take.
