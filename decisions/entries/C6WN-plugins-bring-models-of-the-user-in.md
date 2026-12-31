# C6WN — Plugins bring the models of the user into FreeMoCap

**Status:** accepted, 2026-12-30 (user). It supersedes items 1 to 3 of [9WQ2](9WQ2-import-of-a-deeplabcut-project.md). Items 4 and 5, the path of the
points, stay.

## Decision

1. **Plugins are in FreeMoCap only.** FreeMoCap installs, launches and talks to a plugin. SkellyTracker runs models and pipelines, and knows no
   plugin. It gives one function: check a folder of models and pipelines, and store it.
2. **The plugin does as much as possible.** It finds the model, converts it, and writes the sidecar and the pipeline. Sign-in, the license, the proof
   against the original library and other programs such as Docker are its business. This supersedes SkellyTracker's 5M3Z, where SkellyTracker wrote the sidecar.
3. **One connection.** The messages are JSON-RPC 2.0 on the standard input and output of the plugin. FreeMoCap draws each screen from a JSON Schema.
4. **The interface has a version of its own spec,** [`specs/plugins/`](../../specs/plugins/README.md): the FreeMoCap release that last changed it.
5. **One package for both sides,** `packages/freemocap-plugin-kit`. The launcher of FreeMoCap and the test host of an author run the same code. It also has what each converter plugin must do in the same way, because the first four plugins each wrote their own version of it.
6. **Sources, as for pipelines.** The project has a list of published plugins and a list of experimental ones, each one file in this repository. The user can add other
   sources, with the same fields and in the same dialog as a pipeline repository, and can copy a plugin into the folder. The source gives the label, and the
   published list wins, as in SkellyTracker's T0C1. Changed on 2026-12-30 (user): before, there was one list.
7. **DeepLabCut is the first plugin,** then Roboflow, Ultralytics and OpenMMLab. They ship in the first release after 2.0.0.

## Reason

- Each library has other files, other accounts and other needs. One import window for each of them would grow in FreeMoCap without end.
- Other people can write a plugin with no change in FreeMoCap.
- A plugin that writes its own sidecar needs no change in SkellyTracker for a new library. The check on receipt keeps the format safe.
- A plugin can reach users for tests before it is good enough to publish.
- An exporter of ours and its plugin share the convert step, so there is one code path and not two.

## Consequences

- A plugin runs with all rights of the user. There is no sandbox. FreeMoCap warns before it runs one that is not from its own two lists.
- Somebody who uses SkellyTracker alone cannot launch a plugin, but can add its result.
- A Python environment does not start after its folder moves. FreeMoCap must repair the paths in it, also after its own install (tried on Windows, 2026-12-30: it starts again).
- The window, the routes and the converter download of 9WQ2 left the code before a release had them. The DeepLabCut plugin converted a real project in the app
  first (2026-12-30).
