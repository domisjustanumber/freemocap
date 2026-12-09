# References and intellectual provenance

Each independent repository owns a root `references.bib`, created when it first
needs citations. Core's bibliography belongs here, not in the outer workspace.
Other repositories adopt this policy when relevant work reaches them; do not
pre-create empty bibliographies. This follows SkellySpeak's repository convention
[@skellyspeakGraph2026].

Register sources that materially inform scientific claims, algorithms, architecture,
implementation choices or tutorials: papers, books, standards, websites, source
repositories and documentation all count. Prefer primary sources. This is an
intellectual paper trail, not a requirement to cite trivial syntax or invent
evidence for original design decisions.

Keep an entry that no file cites only when all three are true
([ADR-SC5K](decisions/entries/SC5K-keep-rule-for-uncited-bibliography-entries.md)):

1. It is an external document, for example a paper, a vendor or docs page, a README
   or a model card. A PR, a commit or a source tree of a FreeMoCap repository is not
   a source. Its record is the PR page or the git history.
2. This repository owns the subject. If not, move the entry to the research
   bibliography of the owner. If the owner has an equal entry, delete the entry.
3. The subject still exists. For a built thing, the code that it supports is at
   HEAD. For a refused or never-built option, a contributor can propose it again.

A kept entry must have a citation. For a built thing, put it beside the statement in
that file. For a refused or never-built option, cite it from a research note in
`research/`. The note states the option, the status ("refused" or "not built") and
the reason with its entry ID or commit. If the reason was never written down, the
note says "Reason: not recorded" and gives the commit that added the source. Delete
each other entry. The commit body names each deleted key and its reason.

## Bibliography format

Use UTF-8 BibTeX compatible with Better BibTeX export, stable ASCII citation keys,
braced field values, and protected proper names/corporate authors. Better BibTeX
is a Zotero tool, not a separate bibliography language. Pin existing keys when
using Zotero; preserve custom fields during export [@betterBibtexExport].
Our validator deliberately supports this braced subset, including nested braces
and escapes. Normalize quoted values/macros/concatenation before committing;
unsupported syntax fails rather than being silently ignored. No Zotero installation
or dependency change is required to maintain the file.

Every entry needs `title`, `author` or `editor`, `url`, `urldate` (YYYY-MM-DD),
`review`, and `claim`. Use the appropriate entry type and supply verified publication
metadata: year, venue/publisher, volume/pages, DOI, version or commit as applicable.
For undated websites omit the publication year; access date is not publication date.
Use `@misc` for websites/repositories for conventional BibTeX compatibility.

Custom provenance fields:

* `review`: `metadata`, `abstract`, `excerpt`, `full-text`, or `source-code`.
  This records material inspected, not scientific endorsement or independent validation.
* `claim`: the specific supported proposition or why the source is retained.
* `note`: scope, limitations, inaccessible primary text, version/commit and local
  modifications when these affect interpretation. Required for limited review
  (`metadata`, `abstract`, `excerpt`).

Do not fabricate missing metadata. Record secondary-only access and uncertainty.
Use a stable official URL and DOI when available; pin repository references to a
revision where practical. Merge duplicate sources rather than minting new keys.

## In-text use and checks

Use `[@skellyspeakGraph2026]` beside the supported statement in Markdown/MDX and
source comments; groups use `[@gstreamerPads; @gstreamerScheduling]`.
These are provenance markers; adding this
policy does not install a rendered bibliography plugin. Human-friendly links may
accompany markers. Citation examples use real registered keys, so they are checked.
For YAML/JSON, use a comment with a marker where supported, or reference a cited
design note; structured `sources` fields are not presently scanned.

Run from the repository root with any Python 3.11+ interpreter:

```text
python -B tools/check_references.py
python -B -m unittest discover -s tools -p "test_references.py" -v
```

The checker validates syntax, duplicate keys/fields/URLs/DOIs, required metadata,
review labels and dates, and unresolved bracketed citation keys in repository
Markdown/MDX, Python, Rust, JS/TS, YAML, JSON and TeX source. It skips generated,
environment and dependency directories. Tests use in-memory fixtures. CI runs
without application dependencies or network access. These checks cannot establish
claim support, discover uncited ideas, or certify that links remain accessible;
review every changed claim and its evidence during handoff. Existing uncatalogued
literature is migrated as its owning material is reviewed, not claimed complete.
