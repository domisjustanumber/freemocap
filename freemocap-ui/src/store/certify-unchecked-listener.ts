import {createListenerMiddleware, type UnknownAction} from '@reduxjs/toolkit';
import {CAMERA_UNCHECKED_EVENT, type CameraUncheckedDetail} from '@skellycam/cameras';
import {applyRealtimePipeline} from './slices/realtime/realtime-thunks';
import type {ThunkError} from './slices/thunk-helpers';

/** The detail of the event of a realtime start: the pop-up then starts realtime processing again. The camera turn-on of
 * @skellycam/cameras sends the event itself, with no `action`. */
export type FreemocapUncheckedDetail = CameraUncheckedDetail & {action?: 'realtime'};

/** The detail of the event for a rejected realtime start that skellycam's gate refused, else null. */
export function realtimeUnchecked(action: UnknownAction): FreemocapUncheckedDetail | null {
    const error = (action as {error?: ThunkError}).error;
    if (!applyRealtimePipeline.rejected.match(action) || error?.code !== 'camera-unchecked' || !error.models?.length) return null;
    return {action: 'realtime', models: error.models};
}

/**
 * A realtime start with the 409 `camera-unchecked` opens the pop-up of an unchecked camera model (ADR-E9BT), as a
 * refused camera turn-on of @skellycam/cameras does. The 409 is the answer to that request only: nothing keeps it.
 */
export const certifyUncheckedListenerMiddleware = createListenerMiddleware();

certifyUncheckedListenerMiddleware.startListening({
    // A predicate, not a matcher: the thunks import the store, so they are not yet defined when this module loads.
    predicate: action => realtimeUnchecked(action) !== null,
    effect: action => {
        window.dispatchEvent(new CustomEvent<FreemocapUncheckedDetail>(CAMERA_UNCHECKED_EVENT, {detail: realtimeUnchecked(action)!}));
    },
});
