# Write a plugin

For a person or an agent that writes a converter plugin. You need [uv](https://docs.astral.sh/uv/). You do not need FreeMoCap.

To publish converted models for others, with no plugin, use the model publishing guide of skellytracker.

## 1. Copy the example

Copy [`packages/freemocap-plugin-kit/examples/example-plugin`](../../packages/freemocap-plugin-kit/examples/example-plugin/) into a new repository. In `pyproject.toml`:

- change `[project]` and `[tool.freemocap.plugin]` ([the keys](README.md#the-description));
- build the wheel of `freemocap-plugin-kit`, put it beside `pyproject.toml`, and give its path in `[tool.uv.sources]`.

```sh
uv build --wheel <freemocap>/packages/freemocap-plugin-kit --out-dir .
```

When you replace the wheel later, run `uv lock --upgrade-package freemocap-plugin-kit`. A plain `uv lock` keeps the old hash when the version is the
same, and the install then stops because the hash is wrong.

Keep the module folder beside `pyproject.toml`, and keep `package = false`: else the plugin does not start after its folder moves.
Each install moves the folder one time. Start a Python program with `sys.executable` and `-m`: the other programs in the environment hold the old path.

Change `PLUGIN` in `describe.py` to the name of your plugin. Rename the package. Run `uv sync`.

**Done when** the test host imports the demo project:

```sh
uv run python -m freemocap_plugin_kit.test_host . --answers answers.json
```

The test host needs Python 3.11 and `pyyaml`. When your library needs an older Python, run the test host from another environment and give
the Python of your plugin with `--python`.

## 2. Write the convert step

`convert.py` takes a project of the user and writes ONNX files. Keep it free of `freemocap_plugin_kit`: then a script that publishes
models can use the same code, and each published model also tests your plugin.

- Take the point names, the picture size and the class names from the files of the user, never from a constant.
- **A library can fill in a missing fact and not say so,** for example the 80 COCO names, or a model size from the file name. Read each fact from
  the file itself. Ask the user when it is not there.
- **An ONNX file can hold private data.** Some exporters write the path of the user's dataset in its metadata. Remove each path before you
  calculate the SHA-256.
- **A config file can be a program.** A `.py` config of OpenMMLab runs when the library opens it. Read it as text.
  That is not sufficient when the library then builds a model from it: mmengine imports and calls each dotted name that it finds in a `type`, so a config with
  the type `subprocess.getoutput` runs a command. Accept only the model types on a list of your own, and remove each entry that loads another file, for example
  `init_cfg`. When you cannot do this, warn the user and ask before you open the file.
- **A checkpoint can run code.** `torch.load` with `weights_only=False` runs what is in the file. Use the safe loader of the library for a
  file of a user. When there is none, tell the user, and ask before you load it.
- Compare one picture in the original library and in ONNX Runtime.

**Done when** two real projects with different points convert, and the results of both libraries agree within a limit that you wrote down.

## 3. Describe the model

`describe.py` writes the landmark schema, the sidecar and the pipeline. Read the [places and names](converter.md#the-files) and the specs of skellytracker.
A point name has no space and no `/`: write `_`, and make sure that two points do not get the same name.
When a property of your model has no field in the sidecar spec, stop and ask there. A field that almost fits gives wrong points.

**Done when** the test host says `checked by skellytracker` and `imported`. It runs those checks only when skellytracker is in its
environment, so run it with the Python of skellytracker or FreeMoCap, and give your plugin with `--python`.

## 4. Talk to the user

`__main__.py` has the conversation. Use the calls of [`Host`](../../packages/freemocap-plugin-kit/src/freemocap_plugin_kit/author.py) and the [field kinds](screens.md).

- Call `connect()` before anything prints. Import heavy libraries after the first screen, so that it comes fast.
- Ask everything first. Then call `claim_name`, and then do the long work with `progress`.
- Raise `PluginError` with one sentence that tells the user what to do. Each other error goes to the log.
- A cancel raises `KeyboardInterrupt`. Put the clean-up in `finally`. It has 10 seconds.
- Ask for a key with `SecretStr`. Keep it only when the user agrees, in the data folder or better in the key store of the system. Print no key: the log is a file.
- Ask for the license, or write the one that your library demands.

**Done when** the test host passes with a file of answers for each of these: a good project, a folder with no project, a taken name, and each source that you offer.

## 5. Try it on each system

Install from the lock file alone, in a new folder: `uv sync --frozen --no-dev`.

**Done when** step 4 passes from that folder on each entry of `systems`. A run on a build server counts. Remove a system that you cannot test.

## 6. Publish

Make a zip with only what `uv sync --frozen --no-dev` and the launch need: `pyproject.toml`, `uv.lock`, the wheel, the module folder, and the
license. Leave out `.venv`, tests, tools and exports. Make it with a script, and run step 5 from the unpacked zip. Write a [list file](sources.md#a-list-file) and put both on a web server or in a release.

**Done when** the SHA-256 of the downloaded zip is the one in your list file.
