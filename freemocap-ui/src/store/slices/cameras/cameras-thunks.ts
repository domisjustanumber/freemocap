import {serverClient} from '@/services/server/sdk';
// cameras-thunks.ts
import {createAction, createAsyncThunk} from '@reduxjs/toolkit';
import {RootState} from '../../root-state-types';
import {serverUrls} from '@/services';
import {
    Camera,
    CameraConfig,
    CamerasConnectOrUpdateRequest,
    ConnectCamerasResponse,
    createDefaultCameraConfig,
    DetectCamerasRequest,
    DetectCamerasResponse,
} from './cameras-types';
import {selectSelectedCameraConfigs} from './cameras-selectors';
import {describeError, refusalError, serializeRefusal} from '@/store/slices/thunk-helpers';
import {
    loadPersistedCameraSettings,
    PersistedCameraSettingsMap,
    savePersistedCameraSettings,
} from './camera-settings-storage';

// Dispatched before a connect request that includes RECOMMEND mode cameras.
// Handled by the slice to optimistically flip RECOMMEND → MANUAL so the UI
// clears immediately and the listener doesn't re-trigger during the long request.
export const recommendExposureSent = createAction('cameras/recommendExposureSent');

export const detectCameras = createAsyncThunk<
    Camera[],
    DetectCamerasRequest | undefined,
    { state: RootState }
>(
    'cameras/detect',
    async (request = { filterVirtual: true }, {getState}) => {
        const response = await serverClient().responses.cameras_detect_endpoint_skellycam_camera_detect_post({query:{filter_virtual:request.filterVirtual, ...(request.userAct ? {user_act: true} : {})},});

        if (!response.ok) {
            // A refusal (a check that opens the cameras runs) has the server's sentence in `message` and its `code`.
            const answer = await response.json().catch(() => null);
            throw Object.assign(new Error(describeError(answer) || `Failed to detect cameras: ${response.statusText}`),
                {code: typeof answer?.detail?.code === 'string' ? answer.detail.code : undefined});
        }

        const data: DetectCamerasResponse = await response.json();

        // Load persisted settings from localStorage
        let persisted: PersistedCameraSettingsMap = {};
        try {
            persisted = loadPersistedCameraSettings();
        } catch {
            // Storage was corrupted and has been cleared — proceed with defaults
        }

        const detectedIds = new Set(data.cameras.map(c => c.camera_id));

        // Prune persisted entries for cameras that are no longer detected.

        const prunedPersisted: PersistedCameraSettingsMap = {};
        for (const [id, settings] of Object.entries(persisted)) {
            if (detectedIds.has(id)) {
                prunedPersisted[id] = settings;
            }
        }
        savePersistedCameraSettings(prunedPersisted);

        // The initial APP_STATE can arrive before detection finishes. Preserve
        // its live-camera state instead of waiting for another server change.
        const liveConfigs = new Map(getState().connection.cameraGroups
            .filter(group => group.alive)
            .flatMap(group => Object.entries(group.configs)));

        return data.cameras.map((serverCamera): Camera => {
            const cameraId = serverCamera.camera_id;
            const saved = prunedPersisted[cameraId];

            const defaultConfig = createDefaultCameraConfig(
                cameraId,
                serverCamera.index,
                serverCamera.name,
            );

            // An already-running camera is authoritative when reconnecting.
            // Saved preferences apply when opening a camera, not when inspecting it.
            // (in-memory state for an already-known camera is merged in by the
            // reducer, using the state at fulfillment time rather than this
            // stale dispatch-time snapshot)
            const liveConfig = liveConfigs.get(cameraId) as CameraConfig | undefined;
            const desiredConfig: CameraConfig = liveConfig ? {...liveConfig} : saved
                ? { ...defaultConfig, ...saved.desiredConfig }
                : { ...defaultConfig };

            // A virtual camera is never ticked, also over a stored tick: the server refuses it.
            const selected: boolean = !serverCamera.virtual && (saved?.selected ?? true);
            const realtimeEnabled: boolean = saved?.realtimeEnabled ?? true;

            return {
                id: cameraId,
                name: serverCamera.name,
                index: serverCamera.index,
                actualConfig: liveConfig ?? defaultConfig,
                desiredConfig,
                hasConfigMismatch: false,
                connectionStatus: liveConfigs.has(cameraId) ? 'connected' : 'available',
                selected,
                realtimeEnabled,
                deviceInfo: {
                    virtual: serverCamera.virtual,
                    vendorId: serverCamera.vendor_id,
                    productId: serverCamera.product_id,
                    supportedModes: serverCamera.supported_modes ?? [],
                    usbVersion: serverCamera.usb_version ?? null,
                },
                metrics: undefined,
            };
        });
    }
);

export const camerasConnectOrUpdate = createAsyncThunk<
    ConnectCamerasResponse,
    // retryFailed: a user's update reopens each ticked failed camera; an automatic apply never does (skellycam ADR-Z7F3).
    // notNowModels: the answer "Not now" of the pop-up of an unchecked camera model, for these models (ADR-E9BT).
    { retryFailed?: boolean; notNowModels?: {device: string; product: string | null}[] } | undefined,
    { state: RootState }
>(
    'cameras/connect',
    async ({ retryFailed = true, notNowModels = [] } = {}, { getState, dispatch }) => {
        const state = getState();
        const selectedConfigs = selectSelectedCameraConfigs(state);
        const groupConfigs: Record<string, CameraConfig> = Object.assign({}, ...state.connection.cameraGroups
            .filter(group => group.alive).map(group => group.configs));
        // skellycam keeps each camera that a request does not name, so an unticked camera of the open group is
        // named with use_this_camera false to close it (skellycam specs/windows-capture.md 8.3).
        const cameraConfigs: Record<string, CameraConfig> = {
            ...Object.fromEntries(state.cameras.cameras.filter(cam => !cam.selected && cam.id in groupConfigs)
                .map(cam => [cam.id, { ...groupConfigs[cam.id], use_this_camera: false }])),
            ...selectedConfigs,
        };

        if (Object.keys(cameraConfigs).length === 0) {
            throw new Error('No cameras selected for connection');
        }

        const hasRecommend = Object.values(selectedConfigs).some(
            c => c.exposure_mode === 'RECOMMEND'
        );
        const retryIds = retryFailed
            ? state.cameras.cameras.filter(cam => cam.selected && cam.connectionStatus === 'error').map(cam => cam.id)
            : [];

        const request: CamerasConnectOrUpdateRequest = { camera_configs: cameraConfigs, retry_camera_ids: retryIds,
            ...(notNowModels.length ? { unchecked: 'not-now' as const, not_now_models: notNowModels } : {}) };

        // Optimistically flip RECOMMEND → MANUAL before the request goes out so
        // the UI clears immediately and the listener won't queue another call.
        if (hasRecommend) {
            dispatch(recommendExposureSent());
        }

        // RECOMMEND triggers a slow backend algorithm; give it enough time.
        // Opening camera devices for the first time can also be much slower
        // than re-applying config to cameras that are already running.
        // Opening or closing a camera process takes seconds; a live settings change does not.
        const opensOrCloses = retryIds.length > 0
            || Object.entries(cameraConfigs).some(([id, config]) => config.use_this_camera !== (id in groupConfigs));
        const timeoutMs = hasRecommend ? 60_000 : opensOrCloses ? 15_000 : 3_000;
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        let response: Response;
        try {
            response = await serverClient().responses.camera_group_apply_post_endpoint_skellycam_camera_group_apply_post({headers: { 'Content-Type': 'application/json' }, body: request, signal: controller.signal});
        } finally {
            clearTimeout(timeout);
        }

        if (!response.ok) {
            // A refusal's detail can be an object with the server's sentence in `message`, its `code` and, for the
            // gate of an unchecked camera model, its `models`.
            const answer = await response.json();
            throw refusalError(describeError(answer) || 'Failed to connect to cameras', answer);
        }

        return response.json() as Promise<ConnectCamerasResponse>;
    },
    { serializeError: serializeRefusal }
);


export const closeCameras = createAsyncThunk<void, void, { state: RootState }>(
    'cameras/close',
    async () => {
        const response = await serverClient().responses.close_all_camera_groups_skellycam_camera_group_close_all_delete();

        if (!response.ok) {
            throw new Error(`Failed to close cameras: ${response.statusText}`);
        }
    }
);

