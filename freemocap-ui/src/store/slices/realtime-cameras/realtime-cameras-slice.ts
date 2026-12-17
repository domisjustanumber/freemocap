// The realtime choice of each camera: FreeMoCap state, next to the camera state of @skellycam/cameras (ADR-XAK5).
import {createSelector, createSlice, type Dispatch, type PayloadAction} from '@reduxjs/toolkit';
import {resetCameraSettings, selectCameras} from '@skellycam/cameras';
import type {Camera, CamerasRoot} from '@skellycam/cameras';

/** The stored camera settings: the key of FreeMoCap that `storageKeys.settings` of the camera host names. */
export const CAMERA_SETTINGS_KEY = 'freemocap-camera-settings';
/** The stored realtime choices. `saveToStorage('cameras.realtimeEnabled')` writes the same key. */
export const REALTIME_CHOICES_KEY = 'freemocap:cameras.realtimeEnabled';

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>;

const parse = (raw: string | null): unknown => {
    try {
        return raw === null ? null : JSON.parse(raw);
    } catch {
        return null;
    }
};
const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The realtime choices of the cameras, from storage. Before @skellycam/cameras, each stored camera entry was
 * `{selected, realtimeEnabled, desiredConfig, settingsVersion}`. The package stores `{selected, desiredConfig}` and
 * writes over the other fields. Thus one time, before the first detection, the `realtimeEnabled` of each entry goes to
 * its own key, and the entry loses the two FreeMoCap fields. The package reads the other fields as they are, and it
 * changes a stored automatic frame rate to 30, as `settingsVersion` 2 did. Text that does not parse stays: the
 * package clears it at its first read, as FreeMoCap did.
 */
export function loadRealtimeChoices(storage: Storage): Record<string, boolean> {
    const settings = parse(storage.getItem(CAMERA_SETTINGS_KEY));
    const old = isRecord(settings) ? Object.entries(settings).filter(([, entry]) =>
        isRecord(entry) && ('realtimeEnabled' in entry || 'settingsVersion' in entry)) : [];
    const stored = parse(storage.getItem(REALTIME_CHOICES_KEY));
    const choices: Record<string, boolean> = isRecord(stored)
        ? Object.fromEntries(Object.entries(stored).filter(([, on]) => typeof on === 'boolean')) as Record<string, boolean>
        : {};
    if (old.length === 0) return choices;
    for (const [id, entry] of old as [string, Record<string, unknown>][]) {
        if (typeof entry.realtimeEnabled === 'boolean') choices[id] = entry.realtimeEnabled;
    }
    // the choices first: a stop between the two writes leaves the old entries, and the next start converts them again
    storage.setItem(REALTIME_CHOICES_KEY, JSON.stringify(choices));
    storage.setItem(CAMERA_SETTINGS_KEY, JSON.stringify(Object.fromEntries(Object.entries(settings as object).map(([id, entry]) => {
        if (!isRecord(entry)) return [id, entry];
        const {realtimeEnabled: _realtime, settingsVersion: _version, ...rest} = entry;
        return [id, rest];
    }))));
    return choices;
}

export interface RealtimeCamerasState {
    /** false: the user took the camera out of realtime processing; no entry: in it (the default). */
    enabled: Record<string, boolean>;
}

const initialState = (): RealtimeCamerasState =>
    ({enabled: typeof localStorage === 'undefined' ? {} : loadRealtimeChoices(localStorage)});

export const realtimeCamerasSlice = createSlice({
    name: 'realtimeCameras',
    initialState,
    reducers: {
        realtimeChoiceToggled: (state, action: PayloadAction<string>) => {
            state.enabled[action.payload] = state.enabled[action.payload] === false;
        },
    },
    extraReducers: builder => builder
        // "Reset all" and "Reset" of the package also turn realtime processing on again, as "Clear saved settings" did
        .addCase(resetCameraSettings.pending, (state, action) => {
            if (!action.meta.arg) state.enabled = {};
            else for (const id of action.meta.arg) delete state.enabled[id];
        }),
});

const {realtimeChoiceToggled} = realtimeCamerasSlice.actions;

/** The realtime pipeline includes a camera only while it is ticked; the choice is kept through an untick (ADR-XAK5). A
 * virtual camera is never ticked. */
export const isRealtimeIncluded = (camera: Camera, enabled: Record<string, boolean>): boolean =>
    camera.selected && !camera.deviceInfo.virtual && enabled[camera.id] !== false;

/** The switch of a camera row changes only a ticked camera (ADR-XAK5). */
export const cameraRealtimeToggled = (cameraId: string) =>
    (dispatch: Dispatch, getState: () => CamerasRoot) => {
        if (getState().cameras.cameras.find(camera => camera.id === cameraId)?.selected) dispatch(realtimeChoiceToggled(cameraId));
    };

type RealtimeCamerasRoot = CamerasRoot & {realtimeCameras: RealtimeCamerasState};

export const selectRealtimeChoices = (state: RealtimeCamerasRoot) => state.realtimeCameras.enabled;

/** The cameras of `realtimeCameraIds` of a realtime start. */
export const selectRealtimeCameraIds = createSelector([selectCameras, selectRealtimeChoices],
    (cameras, enabled) => cameras.filter(camera => isRealtimeIncluded(camera, enabled)).map(camera => camera.id));
