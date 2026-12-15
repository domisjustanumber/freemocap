import {createListenerMiddleware, type UnknownAction} from '@reduxjs/toolkit';
import {camerasConnectOrUpdate} from './slices/cameras/cameras-thunks';
import {applyRealtimePipeline} from './slices/realtime/realtime-thunks';
import type {ThunkError, UncheckedCameraModel} from './slices/thunk-helpers';

/** The window event that opens the pop-up of an unchecked camera model (`UncheckedCameraPrompt`). */
export const CAMERA_UNCHECKED_EVENT = 'camera-unchecked';

export interface CameraUncheckedDetail {action: 'connect' | 'realtime'; models: UncheckedCameraModel[]}

/** The detail of the event for a rejected camera turn-on that skellycam's gate refused, else null. */
export function cameraUnchecked(action: UnknownAction): CameraUncheckedDetail | null {
    const kind = camerasConnectOrUpdate.rejected.match(action) ? 'connect'
        : applyRealtimePipeline.rejected.match(action) ? 'realtime' : null;
    const error = (action as {error?: ThunkError}).error;
    if (!kind || error?.code !== 'camera-unchecked' || !error.models?.length) return null;
    return {action: kind, models: error.models};
}

/**
 * A refused turn-on of the cameras (each caller of the connect thunk, the auto-apply of a tick, which swallows its
 * error, and a realtime start) with the 409 `camera-unchecked` opens the pop-up (ADR-E9BT). The 409 is the
 * answer to that request only: nothing keeps it.
 */
export const certifyUncheckedListenerMiddleware = createListenerMiddleware();

certifyUncheckedListenerMiddleware.startListening({
    // A predicate, not a matcher: the thunks import the store, so they are not yet defined when this module loads.
    predicate: action => cameraUnchecked(action) !== null,
    effect: action => {
        window.dispatchEvent(new CustomEvent<CameraUncheckedDetail>(CAMERA_UNCHECKED_EVENT, {detail: cameraUnchecked(action)!}));
    },
});
