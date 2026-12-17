import React from 'react';
import {IconButton} from '@skellycam/style';
import {selectCameras} from '@skellycam/cameras';
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import {realtimeIndication} from '@/services/server/realtime-progress';
import {cameraRealtimeToggled, isRealtimeIncluded, selectRealtimeChoices} from '@/store/slices/realtime-cameras/realtime-cameras-slice';

/**
 * The switch "use in realtime" at the end of a camera row (ADR-XAK5): on while the camera is ticked and the user did
 * not take it out. It acts only on a ticked camera. The camera host gives it as the `beforeSettings` slot of @skellycam/cameras.
 * The bolt has three looks: dim (not in the pipeline), white (in it, and the pipeline does not run on this camera now)
 * and green with a glow (the pipeline runs on this camera now). Green means "running" as in `RealtimeProcessingButton`.
 */
export const RealtimeCameraSwitch: React.FC<{cameraId: string}> = ({cameraId}) => {
    const dispatch = useAppDispatch();
    const camera = useAppSelector(state => selectCameras(state).find(item => item.id === cameraId));
    const choices = useAppSelector(selectRealtimeChoices);
    const running = useAppSelector(state =>
        realtimeIndication(state.pipelines.realtimeTasks, state.connection.realtimePipelines) === 'running'
        && state.connection.realtimePipelines.some(pipeline => pipeline.alive && pipeline.camera_ids.includes(cameraId)));
    if (!camera) return null;
    const included = isRealtimeIncluded(camera, choices);
    const action = included ? 'Remove from realtime pipeline' : 'Add to realtime pipeline';
    const text = `${running ? 'Realtime is running on this camera' : included ? 'Realtime will use this camera' : 'Realtime does not use this camera'}. ${action}`;
    return (
        <IconButton
            icon={running ? 'live-active-icon' : 'live-icon'}
            iconStyle={running ? undefined : {backgroundColor: included ? 'var(--color-icon-primary)' : 'var(--color-icon-dim)'}}
            className="icon-size-20"
            ariaLabel={text}
            disabled={!camera.selected}
            onClick={() => dispatch(cameraRealtimeToggled(cameraId))}
            tooltip={true}
            tooltipText={text}
            tooltipPosition="pos-left"
        />
    );
};
