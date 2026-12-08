import {createListenerMiddleware} from '@reduxjs/toolkit';
import type {RootState} from './root-state-types';
import {applyRealtimePipeline} from './slices/realtime/realtime-thunks';
import {restoreCalibrationSelection, loadRealtimeCalibrationDefault, setCalibrationCleared} from './slices/calibration/calibration-thunks';
import {saveCalibrationTransform} from './slices/calibration/calibration-save';
import {selectActiveRecordingFullPath} from './slices/active-recording/active-recording-slice';
import {recordingCalibrationDefaultReset} from './slices/calibration/calibration-slice';
import {serverStateReceived} from './slices/connection/connection-slice';

export const calibrationSelectionListenerMiddleware = createListenerMiddleware();

const startListening = calibrationSelectionListenerMiddleware.startListening.withTypes<RootState>();
startListening({
    predicate: (_, current, previous) => selectActiveRecordingFullPath(current) !== selectActiveRecordingFullPath(previous),
    effect: (_, api) => { api.dispatch(recordingCalibrationDefaultReset()); },
});
startListening({
    predicate: (action, current, previous) => !restoreCalibrationSelection.fulfilled.match(action)
        && !loadRealtimeCalibrationDefault.fulfilled.match(action)
        && !loadRealtimeCalibrationDefault.rejected.match(action)
        && !restoreCalibrationSelection.rejected.match(action)
        && !saveCalibrationTransform.fulfilled.match(action)
        && !serverStateReceived.match(action)
        && !setCalibrationCleared.fulfilled.match(action)
        && current.calibration.loadedCalibration !== previous.calibration.loadedCalibration,
    effect: (_, api) => {
        const state = api.getState();
        // A calibration that the user loads or selects ends the clear, also with no pipeline (ADR-3C92).
        if (state.calibration.loadedCalibration && state.calibration.serverCalibrationCleared) {
            void api.dispatch(setCalibrationCleared(false));
        }
        if (!state.realtime.isConnected || state.calibration.loadRequestId || state.calibration.error) return;
        void api.dispatch(applyRealtimePipeline({
            ...state.realtime.pipelineConfig,
            aggregator_config: {
                ...state.realtime.pipelineConfig.aggregator_config,
                calibration_toml_path: state.calibration.loadedCalibration?.path ?? null,
            },
        }));
    },
});
// The calibration slice shows no calibration while the server reports a clear (ADR-3C92). When a reported clear
// ends (a new calibration or a server restart), read the server selection again.
startListening({
    predicate: (action) => serverStateReceived.match(action) || setCalibrationCleared.fulfilled.match(action),
    effect: (_, api) => {
        const {calibration} = api.getState();
        if (!calibration.serverCalibrationCleared && api.getOriginalState().calibration.serverCalibrationCleared
            && !calibration.loadedCalibration && !calibration.loadRequestId) {
            void api.dispatch(restoreCalibrationSelection());
        }
    },
});
