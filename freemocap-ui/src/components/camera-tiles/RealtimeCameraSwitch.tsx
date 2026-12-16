import React from 'react';
import {IconButton} from '@skellycam/style';
import {selectCameras} from '@skellycam/cameras';
import {useAppDispatch, useAppSelector} from '@/store/hooks';
import {cameraRealtimeToggled, isRealtimeIncluded, selectRealtimeChoices} from '@/store/slices/realtime-cameras/realtime-cameras-slice';

/**
 * The switch "use in realtime" at the end of a camera row (ADR-XAK5): on while the camera is ticked and the user did
 * not take it out. It acts only on a ticked camera.
 * waits for: the `rowEnd` slot of @skellycam/cameras. Then the camera host gives `rowEnd: cameraId =>
 * <RealtimeCameraSwitch cameraId={cameraId}/>`.
 */
export const RealtimeCameraSwitch: React.FC<{cameraId: string}> = ({cameraId}) => {
    const dispatch = useAppDispatch();
    const camera = useAppSelector(state => selectCameras(state).find(item => item.id === cameraId));
    const choices = useAppSelector(selectRealtimeChoices);
    if (!camera) return null;
    const included = isRealtimeIncluded(camera, choices);
    const text = included ? 'Remove from realtime pipeline' : 'Add to realtime pipeline';
    return (
        <IconButton
            icon={included ? 'live-active-icon' : 'live-icon'}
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
