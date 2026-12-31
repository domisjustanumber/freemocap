# freemocap-plugin-kit

Write a plugin for FreeMoCap, and test it without FreeMoCap. Start with the [author guide](../../specs/plugins/author-guide.md).
The rules are in the [plugin spec](../../specs/plugins/README.md).

| Module | Side | Content |
|---|---|---|
| `freemocap_plugin_kit` | plugin | `connect()` and `Host`: each call that a plugin can make. Standard library only, Python 3.8 or newer. |
| `freemocap_plugin_kit.converter` | plugin | What each converter plugin does in the same way: names, licenses, the places of the files, and a detector in an installed pipeline. It needs `pyyaml` to write files. |
| `freemocap_plugin_kit.running` | FreeMoCap | `run_plugin()`: starts a plugin and answers its messages |
| `freemocap_plugin_kit.description`, `.results`, `.screens` | FreeMoCap | The checks of a description, of the results and of a screen |
| `freemocap_plugin_kit.test_host` | author | Launches a plugin with the answers of a file |
| `freemocap_plugin_kit.pack` | author | Makes the zip of a release |

The side of FreeMoCap needs Python 3.11 and the extra `host`.

## The version

Each plugin holds its own copy of the wheel. Thus raise `version` in `pyproject.toml` with each change in `src/`, and run `uv lock` here, in the example plugin
and at the top of the repository. Two wheels with the same version and different content cannot be told apart in a plugin.

## Tests

```sh
uv run pytest
```

The tests of the example plugin also need `onnx`. With skellytracker in the environment, they run its checks too.
