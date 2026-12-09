// cameras-slice.ts
import {createSlice, PayloadAction} from '@reduxjs/toolkit';
import {
    areConfigsEqual,
    CameraConfig,
    CamerasState,
    createDefaultCameraConfig,
    extractConfigSettings,
    reconcileDetectedCameras,
} from './cameras-types';
import {camerasConnectOrUpdate, closeCameras, detectCameras, recommendExposureSent,} from './cameras-thunks';
import {serverStateReceived, serverDisconnected} from '../connection/connection-slice';
import {
    buildPersistedEntry,
    clearPersistedCameraSettings,
    PersistedCameraSettingsMap,
    savePersistedCameraSettings,
} from './camera-settings-storage';
import {loadFromStorage, saveToStorage} from '../../persistence';

// Persist all current camera desired configs + selection to localStorage
function persistAllCameraSettings(state: CamerasState): void {
    const settingsMap: PersistedCameraSettingsMap = {};
    for (const camera of state.cameras) {
        settingsMap[camera.id] = buildPersistedEntry(camera.desiredConfig, camera.selected, camera.realtimeEnabled);
    }
    savePersistedCameraSettings(settingsMap);
}

const initialState: CamerasState = {
    cameras: [],
    isLoading: false,
    autoApply: true,
    filterVirtualCameras: loadFromStorage('cameras.filterVirtualCameras', true),
    error: null,
    errorCode: null,
};

export const cameraSlice = createSlice({
    name: 'cameras',
    initialState,
    reducers: {
        cameraErrorCleared: (state) => {
            state.error = null;
            state.errorCode = null;
        },
        // ========== Selection ==========
        cameraSelectionToggled: (state, action: PayloadAction<string>) => {
            const camera = state.cameras.find(cam => cam.id === action.payload);
            if (camera && !camera.deviceInfo.virtual) {  // the server refuses a virtual camera
                camera.selected = !camera.selected;
                camera.desiredConfig.use_this_camera = camera.selected;
            }
            persistAllCameraSettings(state);
        },

        cameraRealtimeToggled: (state, action: PayloadAction<string>) => {
            const camera = state.cameras.find(cam => cam.id === action.payload);
            if (camera?.selected) {  // a camera that is not ticked is not included (ADR-XAK5)
                camera.realtimeEnabled = !camera.realtimeEnabled;
            }
            persistAllCameraSettings(state);
        },

        // ========== Configuration ==========
        // User updates desired config
        cameraDesiredConfigUpdated: (
            state,
            action: PayloadAction<{
                cameraId: string;
                config: Partial<CameraConfig>
            }>
        ) => {
            const camera = state.cameras.find(
                cam => cam.id === action.payload.cameraId
            );
            if (camera) {
                camera.desiredConfig = { ...camera.desiredConfig, ...action.payload.config };
                // Check if there's now a mismatch
                camera.hasConfigMismatch = !areConfigsEqual(camera.actualConfig, camera.desiredConfig);
            }
            persistAllCameraSettings(state);
        },


        configCopiedToAll: (state, action: PayloadAction<string>) => {
            const sourceCamera = state.cameras.find(cam => cam.id === action.payload);
            if (!sourceCamera) return;

            // Extract copyable settings (exclude identity fields)
            const settings = extractConfigSettings(sourceCamera.desiredConfig);

            state.cameras.forEach(camera => {
                if (camera.id !== action.payload) {
                    camera.desiredConfig = {
                        ...camera.desiredConfig,
                        ...settings
                    };
                    camera.hasConfigMismatch = !areConfigsEqual(camera.actualConfig, camera.desiredConfig);
                }
            });
            persistAllCameraSettings(state);
        },

        recommendExposureForAll: (state) => {
            state.cameras.forEach(camera => {
                camera.desiredConfig = { ...camera.desiredConfig, exposure_mode: 'RECOMMEND' };
                camera.hasConfigMismatch = !areConfigsEqual(camera.actualConfig, camera.desiredConfig);
            });
            persistAllCameraSettings(state);
        },

        autoApplyToggled: (state) => {
            state.autoApply = !state.autoApply;
        },

        filterVirtualCamerasToggled: (state) => {
            state.filterVirtualCameras = !state.filterVirtualCameras;
        },

        savedSettingsCleared: (state) => {
            clearPersistedCameraSettings();
            for (const camera of state.cameras) {
                const defaultConfig = createDefaultCameraConfig(
                    camera.id,
                    camera.index,
                    camera.name,
                );
                camera.desiredConfig = defaultConfig;
                camera.selected = !camera.deviceInfo.virtual;
                camera.realtimeEnabled = true;
                camera.hasConfigMismatch = !areConfigsEqual(camera.actualConfig, defaultConfig);
            }
        },


    },

    extraReducers: (builder) => {
        builder
            // ========== Detect Cameras ==========
            .addCase(detectCameras.pending, (state) => {
                state.isLoading = true;
                state.error = null;
                state.errorCode = null;
            })
            .addCase(detectCameras.fulfilled, (state, action) => {
                state.isLoading = false;
                state.cameras = reconcileDetectedCameras(state.cameras, action.payload);
                persistAllCameraSettings(state);
            })
            .addCase(detectCameras.rejected, (state, action) => {
                state.isLoading = false;
                state.error = action.error.message || 'Failed to detect cameras';
                state.errorCode = action.error.code ?? null;
            })

            // ========== Recommend Exposure Sent ==========
            .addCase(recommendExposureSent, (state) => {
                state.cameras.forEach(camera => {
                    if (camera.desiredConfig.exposure_mode === 'RECOMMEND') {
                        camera.desiredConfig = { ...camera.desiredConfig, exposure_mode: 'MANUAL' };
                    }
                });
                persistAllCameraSettings(state);
            })

            // ========== Connect Cameras ==========
            .addCase(camerasConnectOrUpdate.pending, (state) => {
                state.isLoading = true;
                state.error = null;
                state.errorCode = null;
            })
            .addCase(camerasConnectOrUpdate.fulfilled, (state, action) => {
                state.isLoading = false;
                // Update both actual and desired configs from server response
                Object.entries(action.payload.camera_configs).forEach(
                    ([cameraId, config]) => {
                        const camera = state.cameras.find(cam => cam.id === cameraId);
                        if (camera) {
                            const failure = action.payload.camera_failures?.[cameraId];
                            camera.actualConfig = config as CameraConfig;
                            camera.desiredConfig = { ...config as CameraConfig };
                            camera.hasConfigMismatch = false;
                            camera.connectionStatus = failure ? 'error' : 'connected';
                            camera.failure = failure ? `${failure.stage}: ${failure.reason}` : undefined;
                        }
                    }
                );
                persistAllCameraSettings(state);
            })
            .addCase(camerasConnectOrUpdate.rejected, (state, action) => {
                state.isLoading = false;
                state.error = action.error.message || 'Failed to connect to cameras';
                state.errorCode = action.error.code ?? null;
            })


            // ========== Close Cameras ==========
            .addCase(closeCameras.fulfilled, (state) => {
                state.cameras.forEach(camera => {
                    camera.connectionStatus = 'available';
                    camera.failure = undefined;
                    camera.metrics = undefined;
                    camera.hasConfigMismatch = false;
                });
            })

            // ========== Server state snapshot (authoritative) ==========
            // Reconcile observed connection state from the pushed snapshot.
            .addCase(serverStateReceived, (state, action) => {
                // A refusal for the required start check or a running check goes once the server no longer requires or
                // runs it; it never gates.
                const certification = action.payload.state.certification;
                if ((state.errorCode === 'start-check-required' && certification?.start_required !== true)
                    || (state.errorCode === 'quick-check-running' && !certification?.run)) {
                    state.error = null;
                    state.errorCode = null;
                }
                const group = Object.values(action.payload.state.camera_groups)[0];
                const groups = Object.values(action.payload.state.camera_groups);
                const connectedIds = new Set<string>();
                const failures = new Map<string, string>();
                for (const group of groups) {
                    if (group.alive) {
                        for (const [cameraId, receivedConfig] of Object.entries(group.configs)) {
                            connectedIds.add(cameraId);
                            // A failed or dead camera stays in the group's configs; its status says why.
                            const status = group.cameras?.[cameraId]?.status;
                            if (status?.state === 'failed' || status?.state === 'dead') {
                                failures.set(cameraId, status.failure ? `${status.failure.stage}: ${status.failure.reason}` : status.state);
                            }
                            const config = receivedConfig as CameraConfig;
                            const camera = state.cameras.find(item => item.id === cameraId);
                            if (!camera) {
                                state.cameras.push({id: cameraId, index: config.camera_index,
                                    name: config.camera_name, actualConfig: config, desiredConfig: {...config},
                                    hasConfigMismatch: false, connectionStatus: 'connected', selected: true,
                                    realtimeEnabled: true, deviceInfo: {}});
                                continue;
                            }
                            // Preserve explicit edits awaiting Apply, while keeping observed
                            // settings current. Equal snapshots must not replace object identities.
                            if (!camera.hasConfigMismatch && !areConfigsEqual(camera.desiredConfig, config)) {
                                camera.desiredConfig = {...config};
                            }
                            if (!areConfigsEqual(camera.actualConfig, config)
                                || camera.actualConfig.camera_index !== config.camera_index
                                || camera.actualConfig.camera_name !== config.camera_name) camera.actualConfig = config;
                            camera.desiredConfig.camera_index = config.camera_index;
                            camera.desiredConfig.camera_name = config.camera_name;
                            camera.index = config.camera_index;
                            camera.name = config.camera_name;
                            camera.hasConfigMismatch = !areConfigsEqual(camera.desiredConfig, config);
                        }
                    }
                }
                state.cameras.forEach(camera => {
                    const failure = failures.get(camera.id);
                    camera.connectionStatus = failure !== undefined ? 'error' : connectedIds.has(camera.id) ? 'connected' : 'available';
                    if (camera.failure !== failure) camera.failure = failure;
                });
            })

            // On websocket disconnect, reset to "not connected" so nothing goes stale.
            .addCase(serverDisconnected, (state) => {
                state.cameras.forEach(camera => {
                    camera.connectionStatus = 'available';
                    camera.failure = undefined;
                    camera.metrics = undefined;
                    camera.hasConfigMismatch = false;
                });
            });
    },
});

export const {
    cameraErrorCleared,
    cameraSelectionToggled,
    cameraRealtimeToggled,
    cameraDesiredConfigUpdated,
    configCopiedToAll,
    recommendExposureForAll,
    autoApplyToggled,
    filterVirtualCamerasToggled,
    savedSettingsCleared,
} = cameraSlice.actions;
