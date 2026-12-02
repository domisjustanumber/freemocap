import {createListenerMiddleware, ListenerEffectAPI} from '@reduxjs/toolkit';
import {cameraDesiredConfigUpdated, cameraSelectionToggled, configCopiedToAll, recommendExposureForAll} from './slices/cameras/cameras-slice';
import {camerasConnectOrUpdate} from './slices/cameras/cameras-thunks';
import {RootState} from './root-state-types';

export const cameraConfigListenerMiddleware = createListenerMiddleware();

// Applies desired config to the backend when auto-apply is enabled.
// Debounced so rapid sequential changes coalesce into a single request.
function liveGroupForSelection(state: RootState) {
    return state.connection.cameraGroups.find(group => group.alive &&
        state.cameras.cameras.some(camera => camera.selected && camera.id in group.configs));
}

// A tick opens or closes a camera while the group is open, as in skellycam's UI; also an untick of the last camera.
function openGroup(state: RootState) {
    return state.connection.cameraGroups.find(group => group.alive && Object.keys(group.configs).length > 0);
}

const autoApplyIn = (liveGroup: (state: RootState) => {id: string} | undefined) => async (_: unknown, api: ListenerEffectAPI<any, any>) => {
    const state = api.getState() as RootState;
    const group = liveGroup(state);
    if (!state.cameras.autoApply || !group) return;

    // debounce: supersede any queued request so only the last value is sent
    api.cancelActiveListeners();
    await api.delay(350);
    const current = api.getState() as RootState;
    if (!current.cameras.autoApply || liveGroup(current)?.id !== group.id) return;

    try {
        await api.dispatch(camerasConnectOrUpdate({retryFailed: false})).unwrap();
    } catch {
        // no-op: backend may be unavailable or no cameras selected
    }
};

const autoApply = autoApplyIn(liveGroupForSelection);

cameraConfigListenerMiddleware.startListening({
    actionCreator: cameraDesiredConfigUpdated,
    effect: autoApply,
});

cameraConfigListenerMiddleware.startListening({
    actionCreator: cameraSelectionToggled,
    effect: autoApplyIn(openGroup),
});

cameraConfigListenerMiddleware.startListening({
    actionCreator: configCopiedToAll,
    effect: autoApply,
});

cameraConfigListenerMiddleware.startListening({
    actionCreator: recommendExposureForAll,
    effect: autoApply,
});
