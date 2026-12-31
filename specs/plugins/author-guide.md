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

**Use the kit, and write no second version of what it has.** The plugins of FreeMoCap once had four versions of the rule that makes an id from a name, and
one of them accepted a name that FreeMoCap refuses after minutes of work. When you need something that another plugin also needs, add it to the kit.

| You need | Use |
|---|---|
| The id of a model, its key in a pipeline, the name of its landmark schema | `converter.model_id`, `model_key`, `schema_name` |
| Point names and class names that a sidecar permits, checked before the conversion | `converter.point_names`, `class_names` |
| The last screen, again until the name is free | `host.ask_name` |
| The list of licenses, and the license in the sidecar | `converter.LICENSES`, `license_block` |
| `source` in a sidecar and a pipeline | `converter.source`. The version is always `1.0.0`, never the one of your plugin, because a new import replaces the old one. |
| The folder of the ONNX files, and each YAML file in its place | `converter.model_folder`, `write_files` |
| A model that finds only boxes, in an installed pipeline | `converter.ask_detector_place`, `detector_pipeline` |
| The zip of a release | `python -m freemocap_plugin_kit.pack` |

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

- Take the point names, the picture size and the class names from the files of the user, never from a constant. Try files of older versions of the library too:
  the first class of an older file can have another number.
- **A library can fill in a missing fact and not say so,** for example the 80 COCO names, or a model size from the file name. Read each fact from
  the file itself. Ask the user when it is not there.
- **An ONNX file can hold private data.** Some exporters write the path of the user's dataset in its metadata. Remove each path before you
  calculate the SHA-256.
- **A config file can be a program.** A `.py` config of OpenMMLab runs when the library opens it. Read it as text.
  That is not sufficient when the library then builds a model from it: mmengine imports and calls each dotted name that it finds in a `type`, so a config with
  the type `subprocess.getoutput` runs a command. Accept only the model types on a list of your own. That is also not sufficient: an argument can name a file that the library then
  opens and runs, for example `metainfo`, `init_cfg` or `pretrained`. So accept only the arguments on a list of your own too, and drop each other one. When you
  cannot do this, warn the user and ask before you open the file.
- **A checkpoint can run code.** `torch.load` with `weights_only=False` runs what is in the file. Use the safe loader of the library for a
  file of a user. When there is none, tell the user, and ask before you load it. A wrong file, for example a text file, also gives `IndexError`, `KeyError` or `EOFError`.
  A safe loader that builds objects of the library is not sufficient: such an object can carry a hook or a replaced `forward`, which runs with the model.
  So take only the weights, the names and the list of layers from the file, and build the model new from the code of the library.
  With `weights_only=True`, torch still builds each class that the library registered with `add_safe_globals`. Call `torch.serialization.clear_safe_globals()` first.
  An `Unpickler` of your own must give no real function of a library: a file can set attributes on it. Give a small object that calls the function and takes no
  state. Refuse a TorchScript file with the reader of torch, because `zipfile` can see another file than torch does.
- **A library can download.** Some libraries get a dataset or weights from an address that the file of the user names, also in the name of a model, for example `hf-hub:...` in timm. Remove the address, or turn the download off.
- **Test this with a prepared file** for each way to run code or to open a file, and check that nothing ran.
- **Compare each ONNX file with the original library** in ONNX Runtime, on a picture of the user when there is one. Write the test so that a NaN fails.
  When the fp32 file differs too much, stop the import. When only the fp16 file does, delete it, tell the user, and import the fp32 file.
  The limit finds a damaged file, so set it well above the difference that a good model has, and write down that difference. A limit must not
  accept an output that is all zeros. When the outputs are boxes in no
  fixed order, pair the boxes first.
- **Write an fp16 file too** when the network permits it, with float32 inputs and outputs. ONNX Runtime calculates much of an fp16 file in float32 on the CPU, so a
  comparison there does not find a value that is too large for fp16. Measure the largest inner values in the fp32 file, or keep the layers that need it in float32.

**Done when** two real projects with different points convert, and the results of both libraries agree within a limit that you wrote down.

## 3. Describe the model

`describe.py` writes the landmark schema, the sidecar and the pipeline. Read the [places and names](converter.md#the-files) and the specs of skellytracker.
The name of a size is height x width, for example `256x192`, in the order of `target_size`. So is the size in the name of an ONNX file.
When a property of your model has no field in the sidecar spec, stop and ask there. A field that almost fits gives wrong points.

**Done when** the test host says `checked by skellytracker` and `imported`. It runs those checks only when skellytracker is in its
environment, so run it with the Python of skellytracker or FreeMoCap, and give your plugin with `--python`.

## 4. Talk to the user

`__main__.py` has the conversation. Use the calls of [`Host`](../../packages/freemocap-plugin-kit/src/freemocap_plugin_kit/author.py) and the [field kinds](screens.md).

- Call `connect()` before anything prints. Import heavy libraries after the first screen, so that it comes fast.
- Ask everything first. The screen with the name comes last, with `host.ask_name`. Then do the long work with `progress`. No question comes after the name.
- A reason to change an answer goes on the screen, in a validator or with `refuse`. It is not a notice: FreeMoCap shows each notice until the end.
- Before `done`, tell the largest difference from the original library with `notice`, and show what the converted model finds with `show_picture`. Write that picture with
  `cv2.imencode(".jpg", picture)[1].tofile(path)`. On Windows, `cv2.imwrite` cannot write in a folder with a letter such as é in its name, and only its result says so.
- A model that finds only boxes does not track by itself. Offer a place for it in an installed pipeline.
- Raise `PluginError` with one sentence that tells the user what to do. Each other error goes to the log.
- A cancel raises `KeyboardInterrupt`. Put the clean-up in `finally`. It has 10 seconds.
- Ask for a key with `SecretStr`. Keep it only when the user agrees, in the data folder or better in the key store of the system. Print no key: the log is a file.
- Ask for the license, or write the one that your library demands. Do not write `unknown` without a question.

**Done when** the test host passes, with no line that starts with `advice`, with a file of answers for each of these: a good project, a folder with no project,
a taken name, and each source that you offer. Keep these runs as tests in your repository. A stand-in for `Host` that you write yourself does not find a wrong message.

## 5. Try it on each system

Install from the lock file alone, in a new folder: `uv sync --frozen --no-dev`.

**Done when** step 4 passes from that folder on each entry of `systems`. A run on a build server counts. Remove a system that you cannot test.

## 6. Publish

Make the zip. It has only what an install and a launch need: `pyproject.toml`, `uv.lock`, the wheels, the module folder and the license.

```sh
uv run python -m freemocap_plugin_kit.pack . <output folder>
```

When a file is beside the plugin folder, for example the license or a package that you share with other scripts, name it in `pyproject.toml`:

```toml
[tool.freemocap.pack]
include = ["../LICENSE", "../my_exporter/**/*.py"]
exclude = ["../my_exporter/publish.py"]
```

Run step 5 from the unpacked zip. Write a [list file](sources.md#a-list-file) and put both on a web server or in a release.

**Done when** the SHA-256 of the downloaded zip is the one in your list file.

## Before a release: compare with the other plugins

A user must not see which person wrote a plugin. Open one published plugin beside yours, and check that both:

- use the kit for each row of the table in step 1, and have no version of their own;
- ask in the same order: the project, the facts that are not in it, the license, the name;
- compare each file, tell the difference and show a picture;
- offer a place in a pipeline for a model that finds only boxes;
- name in `systems` only a system on which the plugin passed, and lock the packages of all three systems when these exist;
- have a `license` in `[project]`.

**Done when** each difference that is left has its reason in your repository.
