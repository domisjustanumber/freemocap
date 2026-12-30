# Decision log

This log records technical decisions of FreeMoCap Core with their reasons. When a decision changes, add an entry that supersedes
the old one. SkellyTracker has its own [log](https://github.com/freemocap/skellytracker/tree/development/decisions).

| # | Decision | Status |
|---|----------|--------|
| [C6WN](entries/C6WN-plugins-bring-models-of-the-user-in.md) | Plugins bring the models of the user into FreeMoCap: one interface, one connection, a store; SkellyTracker knows no plugin | accepted |
| [9WQ2](entries/9WQ2-import-of-a-deeplabcut-project.md) | The import of a DeepLabCut project: a model and a pipeline of the user from one window; the points use the path of the detector type `dlc` | accepted; items 1 to 3 superseded by C6WN |
| [K3WD](entries/K3WD-one-window-for-the-tracking-downloads.md) | One window for the tracking downloads: one folder in the data folder, sizes and licenses, removal, online repositories | accepted |
| [7Q4M](entries/7Q4M-skellytracker-tells-core-what-it-offers.md) | SkellyTracker tells FreeMoCap which pipelines, models and execution providers there are; no built-in lists; the pipeline editor saves for the user | accepted |
| [2FQR](entries/2FQR-skellytracker-pipelines-beside-the-legacy-tracker.md) | The SkellyTracker pipelines run beside the legacy tracker: two engines with the same output, provider choice, exit notice, metrics window, one Python pin | accepted; item 2 superseded by 7Q4M |
