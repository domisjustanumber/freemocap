# LSL: one grouped numeric sample for each source frame

Date: 2026-12-09. Status: not built. No code changed.

This note uses Simplified Technical English. It keeps the source of an option that a contributor can
propose again ([ADR-SC5K](../decisions/entries/SC5K-keep-rule-for-uncited-bibliography-entries.md)). The
facts come from the audit `current-work-plans/03-transport/lsl-protocol-audit.md`. Commit ef385100
(2026-11-02) added the audit. Commit 705f1da9 (2026-12-01) deleted it. Read it with
`git show 705f1da9^:current-work-plans/03-transport/lsl-protocol-audit.md`.

## The option

- The LSL output sends one float32 numeric sample for each selected source frame.
- The stream metadata declares the block offsets, the shapes, the channel kinds, the model, instance and
  camera identities, the row and component labels, and the units.
- The string provenance stream stays. It keeps the exact source nanoseconds. The source nanoseconds must
  not go into float32 or float64.
- The requested channel and model filters apply before the layout is fixed.
- An alternative is a small number of streams, one for each model, if a receiver must subscribe to one
  model only.
- The audit says that the current numeric payloads and the small status codes fit float32 with no new loss.

## The current layout

`freemocap/core/streaming/outputs/lsl.py` has one fixed-shape float32 outlet for each channel identity, and
one string provenance outlet for each pipeline. In the audit run, 4 cameras with a human model and a board
model gave 36 outlets.

## What the LSL FAQ says

Numeric values that are compatible can share one vector. Samples with a shared timestamp that go into
two or more streams make the receiver more complex [@lslNumericGroupingFaq].

The audit says that the current layout is valid use of the API, but it is not the layout that the FAQ
prefers. One outlet for each channel block lets a receiver select each block. It repeats the metadata and
adds cost at startup and in the receiver.

## Status and reason

Status: not built.

Reason, from the audit: the grouped layout can make discovery, startup and the timestamp join simpler. But
it changes how a receiver selects streams, and it needs a versioned layout contract and decoding tests. The
lifecycle fix of commit ef385100 did not include it. After the user accepted live viewing and the saved
XDF recording on 2026-11-02, the audit says: "Grouping remains a future proposal, with no new redesign
authorized."

The audit also says: do not describe the 36-outlet layout as best practice. A grouped layout must
benchmark the public NumPy chunk path of pylsl.
