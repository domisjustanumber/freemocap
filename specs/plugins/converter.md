# Converter plugins

A converter plugin brings a model of the user into FreeMoCap. It finds the model in a folder or in an online account, converts
it to ONNX, and writes the files that tell FreeMoCap how to run it. It only brings a model in: it does not train, and it does not
run while FreeMoCap tracks.

## The files

The plugin writes these files in the work folder. `done` names the YAML files, with paths relative to that folder.

| File | Place |
|---|---|
| Sidecar | `<plugin>/<model_id>/<model_id>.yaml` |
| ONNX files | Beside their sidecar |
| Landmark schema | `landmark_schemas/<name>.yaml` |
| Pipeline | `pipelines/<pipeline_id>.pipeline.yaml` |

FreeMoCap tracks only with a pipeline that gives points. So a model that gives only boxes is of use as the first step of a pipeline with
a point model. The plugin can read an installed pipeline with `pipelines.get`, put its own model in, and hand the result back as a pipeline of its own.

One model or more is necessary. The pipelines are the choice of the plugin: `pipelines.list` and `models.list` tell what a
pipeline can use, for example a detector that finds the person first. The formats belong to skellytracker: the
[sidecar spec](https://github.com/freemocap/skellytracker/tree/development/specs/model-sidecars) and the
[pipeline spec](https://github.com/freemocap/skellytracker/tree/development/specs/tracker-pipelines).

## Names

- `source.name` of each sidecar and pipeline is the name of the plugin. So no plugin can replace a model of FreeMoCap or of another plugin.
- `model_id` and `pipeline_id` have 1 to 50 characters of `a` to `z`, `0` to `9` and `-`, and start with a letter. A device name of Windows is not allowed.
- The name of a landmark schema starts with the name of the plugin and `_`, with `_` for each `-`.
- `names.claim` tells if a `model_id` is free. When an older import has it, FreeMoCap asks the user if the new one may replace it.
  The question names each other pipeline that uses the old model, because it can stop working.
  The plugin sends it before the long work.

## The check

FreeMoCap checks the places, the names and the SHA-256 of each ONNX file. skellytracker then checks each rule of the sidecars and
the pipelines. One problem refuses the whole import, and nothing is stored. The answer to `done` has each problem.

An import that replaces a model in use waits until tracking stops. FreeMoCap removes an import, and the models stay when the user
removes the plugin.

## What the plugin decides

- **The license.** The user is responsible for the license of the model. The plugin asks for it, or writes the one that its library
  demands. FreeMoCap checks only its form. `unknown` with a reason is allowed.
- **The proof.** FreeMoCap demands no proof that the ONNX file gives the results of the original library. A good plugin compares
  one picture in both, and shows the result before `done`.
