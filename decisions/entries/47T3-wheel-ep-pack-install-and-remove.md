# 47T3 — The install and the remove of a wheel EP pack

**Status:** absorbed into
[current-work-plans/02-pipeline/certification.md#ep-packs](../../current-work-plans/02-pipeline/certification.md#ep-packs),
2026-12-14 (owner approved the order of work of the [installer builds](../../current-work-plans/installer-builds.md), step 4;
PR: pending).

## Decision

The rules of [EP packs](../../current-work-plans/02-pipeline/certification.md#ep-packs) that stay are items 3 to 5. Items
1, 2 and 6 change, and the items 7 to 9 are new:

1. **Which EPs.** The app offers the controls for an EP of the Windows ML catalog (`PackStatus.source` `windows-ml`)
   and for a wheel pack of the EP store of skellytracker (`source` `pypi`, `azure` or `amd`: today `cuda`, `trt-rtx`
   and `migraphx`), on Windows and on Linux. The state must not be `unsupported` and not `field_test`. A pack in the
   bundled folder of an offline installer (`place` `bundled`) gets no controls.
2. **Controls.** A Windows ML EP keeps its rules: Install only for `not_installed`, Remove always. A wheel pack shows
   Install for `not_installed`, and Update for `stale` (the install replaces the old pack). It shows Remove only when
   the EP store holds it (`installed` and `place` `store`). Remove asks first, with "Remove" and "Keep".
6. **Texts.** The row of a wheel pack to install shows its download size and its licence links. skellytracker has no
   accept step. The confirmation of a remove says that FreeMoCap deletes the downloaded files.
7. **Progress.** A wheel pack gives the downloaded bytes of the download phase, and the name of each other phase.
   `pack_run` gets `bytes_done` and `bytes_total`.
8. **Results.** An install whose component failed (for example the GPU JPEG decoder) is `done` with the reason
   `component-failed` and the text of skellytracker: the EP works without it. A remove after which the EP store still
   holds the pack is `failed` with the reason `in-use`: the user restarts FreeMoCap and removes it again.
9. **Refusal.** A key with no pack to install or remove gets `no-pack` (HTTP 400). It replaces `not-windows-ml`.

## Reason

- The minimal installer has no CUDA and no TensorRT for RTX. Without these controls, a user of that installer cannot
  get a GPU EP on an NVIDIA GPU ([installer builds](../../current-work-plans/installer-builds.md), step 4).
- The `was-present` rule of a Windows ML package does not apply to a wheel pack, so a stale pack can install again.
- A pack in the bundled folder is read-only. `remove()` of skellytracker never changes it (skellytracker ADR-S4T7).
- On Windows, a loaded EP library holds its files. skellytracker moves such a folder only at a later `gc()`.

## Consequences

- After the install, skellytracker needs a quick check of the EP before a run uses it (skellytracker ADR-ER5X). The
  first-start prompt runs it when the EP has no valid pass ([installer builds](../../current-work-plans/installer-builds.md)).
- The licence text belongs to NVIDIA or AMD. The app shows a link, not an accept step.

## Evidence

- `freemocap/tests/test_ep_packs.py`: the routes, the stale install, the bytes, the component failure and the `in-use`
  remove, with stand-ins for skellytracker. 15 tests pass. **[RUN]** Ubuntu 24.04
- `freemocap-ui/src/services/server/ep-packs.test.tsx` and `freemocap-ui/e2e/ep-pack-panel.spec.ts` show the rows, the
  buttons, the licence link, the bytes and the confirmation in Electron. **[RUN]** Ubuntu 24.04
- A real download, verify and remove of a wheel pack on a GPU: **[NV]**. This machine has no GPU.

## Alternatives rejected

- **A Repair button.** The user can remove, then install. Update covers a stale pack.
- **An accept step for the licence.** skellytracker has none, and the app keeps the same rule.

## Open work

See [open-work.md](../open-work.md), "Installers".
