# The store and other sources

> **What works now:** the Plugins tab of the "Tracking downloads" window, the install, the marks, and a plugin that the user copied.
> FreeMoCap downloads the list of the store. **Not implemented:** other sources.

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

- **The store** is the source that FreeMoCap has from the start. [`plugin_sources.yaml`](../../freemocap/core/plugins/plugin_sources.yaml) has
  its address, on a domain of the project. The address leads to [`plugin_store.json`](../../freemocap/core/plugins/plugin_store.json) of this
  repository on GitHub, so the list can move with no new release. A plugin of somebody else comes in as a pull request.
- **Other sources** are added by the user. FreeMoCap then warns that a plugin runs with all rights of the user. There is no sandbox.

FreeMoCap reads the store at its start only when the user allowed online checks, and never waits for it. It keeps the last list, and has the
list of its own release for a computer that is offline. It never installs or updates a plugin without a click.

It asks the address one time each day, and at once with "Check for new". An answer that is not a list changes nothing.

To add a release of a plugin to the store, run `tools/add_plugin_to_store.py` with the address of its archive. It writes the hashes. Then review
and commit the list. Each user gets it when the commit is on the branch that the address leads to.

## The install

FreeMoCap shows both sizes, the download with all packages and the space on the disk. It downloads the archive, checks its SHA-256, and unpacks it into the install folder. Then it runs
`uv sync --frozen --no-dev` there, with the Python inside the folder. It records the source and the version last, so an install that
stopped is not complete.

An update goes to its place only when it is complete, so the old version works until then. Only an official plugin gets an update.

FreeMoCap keeps its own record of each install in `plugin_records.json`, beside `plugins/` and not in it. So a copied plugin cannot say that it is official.
A removal of a plugin leaves the models and pipelines that it imported. It asks if it must also delete the data folder.

## Where a plugin came from

| Mark | Meaning |
|---|---|
| Official | FreeMoCap downloaded it from the store, and the SHA-256 was right |
| Official, added by you | The user copied it, and each file is equal to `files` of the store. Its packages are not compared. |
| The name of the source | FreeMoCap downloaded it from a source of the user |
| Added by you | Each other plugin in the folder |

FreeMoCap asks one time before the first launch of a plugin that it did not download itself. It asks again when a file of the plugin changes.
