# The plugin sources

A plugin comes from a source: one list of plugins. The rules are those of the pipeline sources in SkellyTracker.

## A list file

A source of plugins is the `https` address of one JSON file. Each host works, and a folder on the computer works too.

```json
{
  "format": "2.1.0-alpha.1",
  "updated": "2026-12-30T12:00:00+00:00",
  "plugins": [
    {
      "name": "example",
      "title": "Example",
      "type": "converter",
      "summary": "Turns a small text file with point names into a model.",
      "author": "FreeMoCap",
      "version": "0.1.0",
      "interface": "2.1.0-alpha.1",
      "systems": ["windows-x86_64", "macos-arm64", "linux-x86_64"],
      "download_bytes": 350000000,
      "installed_bytes": 1400000000,
      "archive": "https://example.org/example-0.1.0.zip",
      "sha256": "<the SHA-256 of the archive>",
      "files": {"pyproject.toml": "<SHA-256>", "uv.lock": "<SHA-256>", "example_plugin/__main__.py": "<SHA-256>"}
    }
  ]
}
```

The author measures `download_bytes` and `installed_bytes` with a real install, and gives the largest of the systems. `uv.lock` is no source for them:
it has no sizes for the packages of some indexes.

`updated` is the time of the last change, in UTC. FreeMoCap uses the newer one of the last download and the list of its own release.

`files` has each file of the archive. FreeMoCap uses it to recognise a plugin that the user copied.

A list has no field for "experimental". The source gives that label.

## The sources

| Source | File in this repository | Address | Label |
|---|---|---|---|
| `prod`, the published plugins | [`plugin_store.json`](../../freemocap/core/plugins/plugin_store.json) | `https://skelly.cam/freemocap/plugins.json` | none |
| `experimental` | [`plugin_store_experimental.json`](../../freemocap/core/plugins/plugin_store_experimental.json) | `https://skelly.cam/freemocap/plugins-experimental.json` | Experimental |
| those that the user adds | none | an `https` address, or a folder | the user sets it |

[`plugin_sources.yaml`](../../freemocap/core/plugins/plugin_sources.yaml) has the two addresses of the project. Each one leads to its file on GitHub, so a
list can move with no new release. A new plugin starts in the experimental list. A plugin of somebody else comes in as a pull request.

The user adds, labels, stops and removes a source in "Online sources", in the same way as a pipeline repository. FreeMoCap keeps them in
`plugin_sources.yaml` of the downloads folder, and a person can edit that file:

```yaml
sources:
  lab-example-plugins-json:
    address: https://lab.example/plugins.json
    experimental: true
    enabled: true
```

A source that is a folder has the list in the file `plugins.json`. There, `archive` can be a path in that folder. A list from the web must give an
`https` address. SkellyTracker knows no plugin, so its own `sources.yaml` cannot hold a plugin source.

**One name in two sources.** `prod` wins over `experimental`, and both win over the sources of the user. So no other source can replace a plugin of
FreeMoCap. A plugin that is installed gets its updates only from the source that it came from. One exception: when it leaves the
experimental list, its updates come from the published list.

**A source that is off** gets no check and offers nothing. A plugin that came from it stays.

FreeMoCap gets the lists at its start only when the user allowed online checks, and never waits for them. It asks each address one time each day, and at once
with "Check for new" and after the user adds a source. It reads a folder each time, also with the online checks off. A source that does not answer
keeps its last list and does not stop the others. The two lists of the project are also in each release, for a computer that is offline. FreeMoCap
uses the newer one of the last download and the list of the release, by `updated`.

To add a release of a plugin, run `tools/add_plugin_to_store.py experimental` with the address of its archive. It writes the hashes. Then review
and commit the list. Each user gets it when the commit is on the branch that the address leads to. To publish an experimental plugin, run it with `prod`, and delete
the entry in the experimental list.

## The install

FreeMoCap shows both sizes, the download with all packages and the space on the disk. It downloads the archive, checks its SHA-256, and unpacks it into the install folder. Then it runs
`uv sync --frozen --no-dev` there, with the Python inside the folder. It records the source and the version last, so an install that
stopped is not complete.

An update goes to its place only when it is complete, so the old version works until then. Only a plugin that FreeMoCap downloaded gets an update. It never installs or updates a plugin without a click.

FreeMoCap keeps its own record of each install in `plugin_records.json`, beside `plugins/` and not in it. So a copied plugin cannot say that it is official.
A removal of a plugin leaves the models and pipelines that it imported. It asks if it must also delete the data folder.

## Where a plugin came from

| Mark | Meaning |
|---|---|
| Official | FreeMoCap downloaded it from one of its two lists, and the SHA-256 was right |
| Official, added by you | The user copied it, and each file is equal to `files` in one of the two lists of FreeMoCap. Its packages are not compared. |
| From your source | It is from a source that the user added. This mark shows also before the install. |
| Added by you | Each other plugin in the folder |

Each mark can have the label Experimental beside it. "Official" tells who gave the files, and "Experimental" how much they are tested.

A plugin runs with all rights of the user. There is no sandbox. So FreeMoCap asks one time before the first launch of each plugin that is not "Official". It asks again when a
file of the plugin changes, also after an update.
