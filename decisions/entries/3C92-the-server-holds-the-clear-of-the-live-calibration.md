# 3C92 — The server holds the clear of the live calibration

**Status:** absorbed into
[freemocap/tests/test_realtime_startup_lifecycle.py](../../freemocap/tests/test_realtime_startup_lifecycle.py),
[freemocap/tests/pipelines/test_realtime_calibration_resume.py](../../freemocap/tests/pipelines/test_realtime_calibration_resume.py),
[freemocap/tests/calibration/test_calibration_state_latch.py](../../freemocap/tests/calibration/test_calibration_state_latch.py),
[freemocap/tests/test_realtime_lifecycle.py](../../freemocap/tests/test_realtime_lifecycle.py),
[freemocap-ui/src/store/calibration-clear.test.ts](../../freemocap-ui/src/store/calibration-clear.test.ts), 2026-12-09
(the owner asked for the clean-up of the decision logs; PR: pending). It was accepted on 2026-12-08 (owner: approved
the feature, chose the three events that end a clear, and chose the application as the owner of the clear).

## Decision

1. **Owner.** `FreemocapApplication.calibration_cleared` holds the clear of the live calibration. It holds the clear
   also when no realtime pipeline runs. The server keeps it in memory only.
2. **Explicit action.** `PUT /freemocap/realtime/calibration-clear` with the body `{"cleared": true}` clears the live
   calibration. The body `{"cleared": false}` ends the clear. The response gives the value of the server. Each
   running pipeline takes the value through `RealtimePipeline.set_calibration_cleared`.
3. **Pipeline.** `RealtimeAggregatorNodeConfig.calibration_cleared` gives the value to the aggregator. A new pipeline
   starts with the value of the application. `RealtimePipeline.update_config` keeps the value of the pipeline: a value
   in settings from a client, from `PUT /realtime/filter-config` or from the settings that a calibration recording
   restores has no effect. With `True`, `CalibrationStateTracker` loads no file and `check_for_update` watches no
   file. Two or more cameras get 2D results only. One camera keeps its planar points
   ([ADR-7YH7](../../freemocap/decisions/entries/7YH7-planar-points-for-one-camera-with-a-non-applicable-calibration.md)).
   `calibration_toml_path: None` with no clear keeps its meaning: the most recent calibration, with hot reload.
4. **End of a clear.** Only these three events end a clear. A stop and a new start of real-time processing do not
   end it.
   - The user loads or selects a calibration. The UI sends `{"cleared": false}`.
   - A new successful calibration. `FreemocapApplication.end_calibration_clear_after_new_calibration` compares the
     time stamp of the most recent calibration file with its time stamp at the clear. The application collector calls
     it each 0.5 s. When the time stamp changes, the clear ends, also with no pipeline.
   - A server restart. The server saves no clear on disk.
5. **The UI reads the clear from the server.** The `state` of each `app_state` message has `calibration_cleared`, also
   when no pipeline runs. `calibration-slice.ts` keeps the last observation of the server in
   `serverCalibrationCleared`. It sets `loadedCalibration` to null while the server reports a clear. A default or a
   restored selection does not show while the server reports a clear. When a reported clear ends,
   `calibration-selection-listener.ts` reads the server selection again with `restoreCalibrationSelection`. The UI
   keeps no clear flag of its own.
6. **The control.** In streaming mode, the control beside the calibration menu has the icon `cancelcalibrate-icon`
   and the tip "Clear calibration". It sends the explicit clear. It is disabled only when the UI has no connection to
   the server. The clear needs no camera group and no pipeline. The menu item "Load most recent calibration TOML
   (default)" stays. Playback mode does not change.

## Reason

- A tester compared upstream `development` before (`18901a2f`) and after (`beae8973`) the merge of the sfn26 branch.
  After the merge, the user could not clear a calibration while cameras stream. The control loaded the most recent
  calibration instead.
- The server had no state "no calibration": `None` in `calibration_toml_path` means the most recent calibration. A
  clear in the UI only would show a state that the server does not have.
- A clear on each pipeline ended at each stop of real-time processing, and a stale client value in a settings update
  could clear again after a new calibration. An owner in the application and an explicit action remove both faults:
  only the user action and the three end events change the clear.

## Evidence

- `freemocap/tests/calibration/test_calibration_state_latch.py::test_a_cleared_calibration_loads_nothing_until_the_clear_ends`.
- `freemocap/tests/pipelines/test_realtime_calibration_resume.py::test_client_settings_never_change_the_clear_of_the_calibration`.
- `freemocap/tests/test_realtime_startup_lifecycle.py::test_the_application_clear_of_the_calibration_reaches_each_new_pipeline_until_a_new_calibration`.
- `freemocap/tests/test_realtime_lifecycle.py::test_app_state_with_no_pipeline_reports_the_clear_of_the_calibration`.
- `freemocap-ui/src/store/calibration-clear.test.ts`.
- The new field changes the wire bytes of `app_state`. The builder of
  `freemocap/tests/streaming_fixtures/regenerate_message_golden.py` wrote `message_app_state_golden.bin` again, and
  the same file was copied to `freemocap-ui/src/services/server/transport/__fixtures__/`. The other golden files
  did not change.

## Alternatives rejected

- A special string in `calibration_toml_path`. A path field must hold a path.
- The clear as a field of each config apply. A stale client copy carries an old clear back in.
- The clear on each pipeline. A stop and a start of real-time processing end it, and no clear is possible with
  processing off.
- A clear flag in the UI store. It can disagree with the server after a reconnect or a restart.
- The end of a clear by the UI when a calibration task completes. The owner chose an end by the server.
