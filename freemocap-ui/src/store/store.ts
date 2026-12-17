import {configureStore} from "@reduxjs/toolkit";
import {createCamerasReducer, startCameraListeners} from "@skellycam/cameras";
import type {CamerasDispatch, CamerasMatchers, CamerasRoot} from "@skellycam/cameras";
import {camerasHost} from "@/store/cameras-host";
import {calibrationSelectionListenerMiddleware} from './calibration-selection-listener';
import {recordingListListenerMiddleware} from "@/store/recording-list-listener";
import {persistenceListenerMiddleware} from "@/store/persistence-listener";
import {legacyExecutionProviderListenerMiddleware} from "@/store/legacy-execution-provider-listener";
import {certifyUncheckedListenerMiddleware} from "@/store/certify-unchecked-listener";
import {realtimeRestartListenerMiddleware} from "@/store/realtime-restart-listener";
import {providerChoiceListenerMiddleware, providerChoiceSlice} from "@/store/provider-choice";
import {realtimeCamerasSlice} from "@/store/slices/realtime-cameras/realtime-cameras-slice";
import {serverDisconnected, serverStateReceived} from "@/store/slices/connection/connection-slice";
import {stopRecording} from "@/store/slices/recording/recording-thunks";
import {stopCalibrationRecording} from "@/store/slices/calibration/calibration-thunks";
import {stopMocapRecording} from "@/store/slices/mocap/mocap-thunks";
import {recordingSlice} from "@/store/slices/recording";
import {videosSlice} from "@/store/slices/videos";
import {realtimeSlice} from "@/store/slices/realtime";
import {connectionSlice} from "@/store/slices/connection";
import {calibrationSlice} from "@/store/slices/calibration/calibration-slice";
import {mocapSlice} from "@/store/slices/mocap/mocap-slice";
import {localeSlice} from "@/store/slices/locale";
import {pipelinesSlice} from "@/store/slices/pipelines/pipelines-slice";
import {blenderSlice} from "@/store/slices/blender/blender-slice";
import {ffmpegSlice} from "@/store/slices/ffmpeg/ffmpeg-slice";
import {recordingStatusSlice} from "@/store/slices/recording-status/recording-status-slice";
import {activeRecordingSlice} from "@/store/slices/active-recording/active-recording-slice";
import playbackDataReducer from "@/store/slices/playback-data/playback-data-slice";
import { modelSlice } from "@/store/slices/model";
import { conventionSlice } from "@/store/slices/convention";
import { cameraLayoutSlice } from "@/store/slices/camera-layout";
import {processingStagesSlice} from "@/store/slices/processing-stages";

// The three actions of FreeMoCap that the camera reducer of @skellycam/cameras takes. The recording stops are read in
// functions: a thunk can import the store, so it is not defined when this module loads.
const camerasMatchers: CamerasMatchers = {
    isServerState: serverStateReceived.match,
    isServerGone: action => serverDisconnected.match(action),
    isRecordingStopped: action => stopRecording.fulfilled.match(action) || stopCalibrationRecording.fulfilled.match(action)
        || stopMocapRecording.fulfilled.match(action),
};

export const store = configureStore({
    middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware({thunk: {extraArgument: {cameras: camerasHost}}})
            .concat(calibrationSelectionListenerMiddleware.middleware)
            .concat(recordingListListenerMiddleware.middleware)
            .concat(persistenceListenerMiddleware.middleware)
            .concat(legacyExecutionProviderListenerMiddleware.middleware)
            .concat(certifyUncheckedListenerMiddleware.middleware)
            .concat(realtimeRestartListenerMiddleware.middleware)
            .concat(providerChoiceListenerMiddleware.middleware),
    reducer: {
        cameras: createCamerasReducer(camerasMatchers, camerasHost.storageKeys),
        realtimeCameras: realtimeCamerasSlice.reducer,
        recording: recordingSlice.reducer,
        videos: videosSlice.reducer,
        realtime: realtimeSlice.reducer,
        connection: connectionSlice.reducer,
        calibration: calibrationSlice.reducer,
        mocap: mocapSlice.reducer,
        locale: localeSlice.reducer,
        pipelines: pipelinesSlice.reducer,
        blender: blenderSlice.reducer,
        ffmpeg: ffmpegSlice.reducer,
        recordingStatus: recordingStatusSlice.reducer,
        activeRecording: activeRecordingSlice.reducer,
        playbackData: playbackDataReducer,
        model: modelSlice.reducer,
        convention: conventionSlice.reducer,
        cameraLayout: cameraLayoutSlice.reducer,
        processingStages: processingStagesSlice.reducer,
        providerChoice: providerChoiceSlice.reducer,
    },
});
// the stored camera settings follow the camera list (@skellycam/cameras)
startCameraListeners(persistenceListenerMiddleware.startListening.withTypes<CamerasRoot, CamerasDispatch>());
