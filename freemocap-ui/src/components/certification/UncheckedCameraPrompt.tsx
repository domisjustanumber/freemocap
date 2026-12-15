import {useCallback, useEffect, useState} from 'react';
import {store} from '@/store';
import {useAppDispatch} from '@/store/hooks';
import {camerasConnectOrUpdate} from '@/store/slices/cameras/cameras-thunks';
import {applyRealtimePipeline} from '@/store/slices/realtime/realtime-thunks';
import {CAMERA_UNCHECKED_EVENT, type CameraUncheckedDetail} from '@/store/certify-unchecked-listener';
import {UncheckedCameraDialog} from '@/certify-app/UncheckedCameraDialog';
import type {NotNowModel} from '@/certify-app/unchecked-camera';

/**
 * freemocap's glue of the shared pop-up of an unchecked camera model (ADR-E9BT): the `camera-unchecked` event opens it
 * with the models of the 409, and `turnOn` sends the same turn-on again with the current settings, not a saved body.
 * Each event mounts a new pop-up.
 */
export function UncheckedCameraPrompt() {
    const dispatch = useAppDispatch();
    const [prompt, setPrompt] = useState<CameraUncheckedDetail & {count: number} | null>(null);
    useEffect(() => {
        const onEvent = (event: Event) => {
            const detail = (event as CustomEvent<CameraUncheckedDetail>).detail;
            setPrompt(previous => ({...detail, count: (previous?.count ?? 0) + 1}));
        };
        window.addEventListener(CAMERA_UNCHECKED_EVENT, onEvent);
        return () => window.removeEventListener(CAMERA_UNCHECKED_EVENT, onEvent);
    }, []);
    const action = prompt?.action;
    const turnOn = useCallback((notNowModels: NotNowModel[]) => {
        if (action === 'realtime') {
            void dispatch(applyRealtimePipeline({...store.getState().realtime.pipelineConfig, notNowModels}));
        } else {
            void dispatch(camerasConnectOrUpdate({notNowModels}));
        }
    }, [dispatch, action]);
    const close = useCallback(() => setPrompt(previous => previous && {...previous, models: []}), []);
    if (!prompt?.models.length) return null;
    return <UncheckedCameraDialog key={prompt.count} open models={prompt.models} turnOn={turnOn} onClose={close}/>;
}
