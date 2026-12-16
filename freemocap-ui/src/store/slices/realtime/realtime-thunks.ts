import {serverClient} from '@/services/server/sdk';
import {createAsyncThunk} from "@reduxjs/toolkit";
import {TemporalConfig} from '@/types/temporal-config';
import {requestTemporalSettings} from '@/services/server/temporal-settings';
import {selectSelectedCameraConfigs} from "@skellycam/cameras";
import type {RootState} from "@/store";
import {selectRealtimeCameraIds} from "@/store/slices/realtime-cameras/realtime-cameras-slice";
import {serverUrls} from "@/services";
import {PipelineApplyResponse, RealtimePipelineConfig} from "@/store/slices/realtime/realtime-types";
import {selectCalibrationConfig, selectLoadedCalibration} from "@/store/slices/calibration/calibration-slice";
import {loadRealtimeCalibrationDefault} from '@/store/slices/calibration/calibration-thunks';
import {getDetailedErrorMessage, refusalError, serializeRefusal} from '@/store/slices/thunk-helpers';
import {realtimePipelineSettings} from './realtime-settings';
import {checkStartupStopped} from '@/services/server/startup-stopped';

export const applyRealtimePipeline = createAsyncThunk<
    PipelineApplyResponse,
    // notNowModels: the answer "Not now" of the pop-up of an unchecked camera model, for these models (ADR-E9BT).
    // cameraIds: a restart after a change of the camera set (realtime-restart-listener.ts) with these open cameras; it
    // sends no camera configs, so the restart opens, closes and retries no camera.
    RealtimePipelineConfig & {notNowModels?: {device: string; product: string | null}[]; cameraIds?: string[]},
    { state: RootState }
>(
    'realtime/apply',
    async ({notNowModels = [], cameraIds, ...realtimeConfig}, {getState, dispatch}) => {
        if (getState().calibration.loadRequestId) throw new Error('Wait for the selected calibration to finish loading.');
        // While the server reports a clear, send no calibration; the server keeps the clear (ADR-3C92).
        const cleared = getState().calibration.serverCalibrationCleared;
        // Null is the product's default-calibration selection. The backend also
        // resolves null independently; load it here to keep the displayed file
        // and board definition in agreement before submitting the live config.
        if (!cleared && !selectLoadedCalibration(getState())) {
            const selection = await dispatch(loadRealtimeCalibrationDefault());
            if (loadRealtimeCalibrationDefault.rejected.match(selection) && !selectLoadedCalibration(getState())) {
                throw new Error(selection.payload ?? selection.error.message ?? 'Could not load the most recent calibration.');
            }
        }
        // The UI's per-camera `selected` / `realtimeEnabled` flags are hints, not gates.
        // When the UI has an explicit camera selection, send it so the server connects
        // (or reconfigures) exactly those cameras alongside the pipeline. When it does
        // not, send `null` for both fields — the server then attaches the pipeline to
        // whatever camera group is already live. Sending `{}` / `[]` here would trip the
        // server's "no valid camera configs" guard instead of falling through to that
        // existing-group path.
        const selectedCameraConfigs = selectSelectedCameraConfigs(getState());
        const cameraConfigs = !cameraIds && Object.keys(selectedCameraConfigs).length > 0 ? selectedCameraConfigs : null;
        const realtimeEnabledIds = cameraIds ?? selectRealtimeCameraIds(getState());
        // Null (all cameras) only when the UI has no camera selection; an empty realtime set is not "all cameras".
        if (cameraConfigs && realtimeEnabledIds.length === 0) throw new Error('No camera is in the real-time set.');
        const realtimeCameraIds = realtimeEnabledIds.length > 0 ? realtimeEnabledIds : null;
        const calibrationConfig = selectCalibrationConfig(getState());
        if (getState().calibration.loadRequestId) throw new Error('Wait for the selected calibration to finish loading.');
        const selectedCalibration = cleared ? null : selectLoadedCalibration(getState());
        const calibrationTomlPath = selectedCalibration?.path ?? null;
        // Automatic calibration may detect a different board than the editable
        // creation settings. Live detections must use the selected file's board.
        const savedBoard = selectedCalibration?.metadata.board;
        const liveBoard = savedBoard ? {
            squares_x: savedBoard.squares_x,
            squares_y: savedBoard.squares_y,
            square_length_mm: savedBoard.square_length_mm,
            marker_length_ratio: savedBoard.marker_length_ratio,
            aruco_dictionary_enum: savedBoard.aruco_dictionary_enum,
        } : calibrationConfig.charucoBoard;

        const configWithBoard = realtimePipelineSettings({
            ...realtimeConfig,
            // The one saved timing setting; the server reads it when the pipeline starts.
            log_pipeline_times: getState().mocap.config.logPipelineTimes,
            camera_node_config: {
                ...realtimeConfig.camera_node_config,
                charuco_board: liveBoard,
            },
            aggregator_config: {
                ...realtimeConfig.aggregator_config,
                calibration_toml_path: calibrationTomlPath,
            },
        });

        const response = await serverClient().responses.pipeline_apply_endpoint_freemocap_realtime_apply_post({headers: {'Content-Type': 'application/json'}, body: {
                realtimeConfig: configWithBoard,
                cameraConfigs,
                realtimeCameraIds,
                ...(notNowModels.length ? {unchecked: 'not-now' as const, not_now_models: notNowModels} : {}),
            }});

        if (!response.ok) {
            await checkStartupStopped(response);
            const answer = await response.clone().json().catch(() => null);
            throw refusalError(`Failed to apply realtime: ${await getDetailedErrorMessage(response)}`, answer);
        }

        return response.json() as Promise<PipelineApplyResponse>;
    },
    {serializeError: serializeRefusal}
);

export const closePipeline = createAsyncThunk<void, void, { state: RootState }>(
    'realtime/close',
    async () => {
        const response = await serverClient().responses.stop_realtime_pipelines();

        if (!response.ok) {
            throw new Error(`Failed to close realtime: ${await getDetailedErrorMessage(response)}`);
        }
    }
);

export const resetSkeletonFitter = createAsyncThunk<void, void, { state: RootState }>(
    'realtime/resetSkeletonFitter',
    async () => {
        const response = await serverClient().responses.reset_skeleton_fitter_endpoint_freemocap_realtime_reset_skeleton_fitter_post();

        if (!response.ok) {
            throw new Error(`Failed to reset skeleton fitter: ${await getDetailedErrorMessage(response)}`);
        }
    }
);

export const fetchTemporalConfig = createAsyncThunk('realtime/readTemporal', async () => {
    return requestTemporalSettings();
});

export const applyTemporalConfig = createAsyncThunk('realtime/applyTemporal', async (config: TemporalConfig) => {
    return requestTemporalSettings(config);
});
