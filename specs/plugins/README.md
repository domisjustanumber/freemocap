# Plugins

**Version:** 2.1.0-alpha.1 (draft). The number is the FreeMoCap release that last changed the interface. A plugin that
declares it needs that release or a newer one. A draft promises nothing to another draft.

A plugin is a separate program that FreeMoCap installs, launches and talks to. FreeMoCap draws its screens and checks its
results. Everything else is the business of the plugin: sign-in, licenses, the proof of its work, and what it needs on the
computer.

| Page | Content |
|---|---|
| This page | Each plugin: the description, the folders, the launch, the messages |
| [Screens](screens.md) | What a plugin can ask and show |
| [Converter plugins](converter.md) | The first type: it brings a model of the user into FreeMoCap |
| [The plugin sources](sources.md) | The published list, the experimental list and those of the user, the list files, the install, and where a plugin came from |
| [Author guide](author-guide.md) | The steps to write a plugin |

The package [`freemocap-plugin-kit`](../../packages/freemocap-plugin-kit/README.md) implements both sides. Its tests run its
[example plugin](../../packages/freemocap-plugin-kit/examples/example-plugin/), and hold the tables of these pages equal to the code.

## The description

A plugin is a Python project with a `pyproject.toml` and a `uv.lock`. The table `[tool.freemocap.plugin]` describes it.

| Key | Content |
|---|---|
| `name` | The unique name: 1 to 40 characters of `a` to `z`, `0` to `9` and `-`. It starts with a letter. `user`, `skellytracker` and `freemocap` are taken, and so are the device names of Windows, for example `con` and `com1`. |
| `title` | The name for people |
| `type` | `converter`. FreeMoCap lists a plugin of another type as "needs a newer FreeMoCap". |
| `summary` | One sentence for the list of plugins |
| `interface` | The version of this spec that the plugin needs |
| `module` | The Python module that FreeMoCap starts |
| `systems` | One or more of `windows-x86_64`, `macos-arm64`, `linux-x86_64` |
| `writes` | Of a converter: the versions of the `sidecar` and the `pipeline` format that it writes |

The version of the plugin is `[project] version`.

**Which FreeMoCap runs it.** The major version must be equal, and FreeMoCap must be the same version or newer. FreeMoCap checks this,
and the system, before it starts the plugin. An interface goes away only in a new major version of FreeMoCap.

## The folders

| Folder | Rule |
|---|---|
| Install folder: `plugins/<name>/` of the downloads folder | The project, its Python and its packages. The plugin does not write here. |
| Data folder: `plugin_data/<name>/` of the downloads folder | What the plugin must remember between two launches, for example a sign-in. An update keeps it. It is outside the install folder, so a copy of the install folder carries no sign-in. |
| Work folder | New for each launch, and deleted after it. The plugin writes its results here. |

The install must work with no git and no compiler on the computer. So a plugin takes no package from git.
It can use another package index than PyPI, for example the CPU index of PyTorch, when that index needs no sign-in. `uv.lock` must have the
hash of each package. An index can have no hashes, for example the one of mmcv: then give the address of the wheel for each system in `[tool.uv.sources]`.

A user can copy an install folder to another computer with the same system. A Python environment holds the full path of its
Python, so FreeMoCap must write the new path into `.venv/pyvenv.cfg` before it starts a plugin whose folder moved. The project itself must not
be installed in its environment (`package = false` for uv), because that writes one more full path.

## The launch

1. FreeMoCap runs `<the Python of the plugin> -m <module>`. The current folder is the work folder, and Python loads no module from it, so a file that a
   library writes there cannot run at the next launch. `PYTHONPATH` names the install folder.
2. The plugin sends messages on its standard output. FreeMoCap answers on its standard input. This is the only connection.
3. The standard error of the plugin is its log. FreeMoCap keeps it for the user.
4. The launch ends with `done`, with `fail`, or when the plugin ends. A plugin that ends with the exit code 0 and no `done`
   imported nothing, which is not an error.

**Cancel.** FreeMoCap closes the standard input. The plugin then has 10 seconds to clean up, for example to stop a container.
After that, FreeMoCap ends it with each program that it started.

## The messages

Each message is one line of UTF-8 with one [JSON-RPC 2.0](https://www.jsonrpc.org/specification) object, with `params` as an
object. Only the plugin starts a message. One with an `id` gets an answer. The first message must be `start`. A line that is no
message ends the launch.

| Method | Answer | Parameters and result |
|---|---|---|
| `start` | yes | `interface` → `interface`, `freemocap_version`, `work_folder`, `data_folder` |
| `screen.ask` | yes | `schema`, `values`, `errors` → `answers` ([Screens](screens.md)) |
| `screen.progress` | no | `fraction` (0 to 1, or null when it is not known), `text` |
| `screen.notice` | no | `text` |
| `screen.picture` | no | `path` of a PNG or JPEG in the work folder, `title` |
| `screen.open_address` | no | `address`: `https`, or `http` to this computer. It opens in the browser of the user. |
| `models.list` | yes | → `models`: `key`, `name`, `roles`, `sizes`. The `key` goes into a pipeline as it is: the one of an imported model has its version. FreeMoCap downloads a model that is not on the computer when the user wants the pipeline. |
| `pipelines.list` | yes | → `pipelines`: `key`, `name`, `description` |
| `pipelines.get` | yes | `key` → `pipeline`: the content of an installed pipeline |
| `pipelines.format` | yes | → what a pipeline can contain |
| `pipelines.check` | yes | `pipeline` → `problems`. The pipeline can use only models of `models.list`, so not the new one. |
| `names.claim` | yes | `model_id` → `free` ([Converter plugins](converter.md#names)) |
| `done` | yes | `models`, `pipelines`, `landmark_schemas` → `keys` ([Converter plugins](converter.md)) |
| `fail` | no | `message`: one sentence for the user |

A refusal is a JSON-RPC error with the code -32000, a `message`, and `data.problems` with each reason. FreeMoCap also refuses a
method that it does not know, so a plugin can ask and go on without it. A refused message with no `id` ends the launch.
