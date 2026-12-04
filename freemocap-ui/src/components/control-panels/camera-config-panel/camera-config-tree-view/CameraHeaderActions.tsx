import React, {useCallback, useEffect, useState} from "react";

import {useAppDispatch, useAppSelector} from "@/store";
import {
    camerasConnectOrUpdate,
    closeCameras,
    detectCameras,
} from "@/store/slices/cameras/cameras-thunks";
import {recommendExposureForAll, selectConnectedCameras, selectFilterVirtualCameras, selectIsLoading} from "@/store/slices/cameras";
import {selectIsAnyRecording} from "@/store/slices/recording/recording-slice";
import {useTranslation} from 'react-i18next';
import IconButton from "@/components/ui-components/IconButton";
import ButtonSm from "@/components/ui-components/ButtonSm";

export const CameraHeaderActions: React.FC = () => {
    const dispatch = useAppDispatch();
    const {t} = useTranslation();
    const [isStoppingCameras, setIsStoppingCameras] = useState(false);

    const isLoading = useAppSelector(selectIsLoading);
    const connectedCameras = useAppSelector(selectConnectedCameras);
    const isRecording = useAppSelector(selectIsAnyRecording);
    const filterVirtualCameras = useAppSelector(selectFilterVirtualCameras);

    useEffect(() => {
        if (isStoppingCameras && connectedCameras.length === 0) {
            setIsStoppingCameras(false);
        }
    }, [isStoppingCameras, connectedCameras.length]);

    const handleDetect = useCallback(() => {
        dispatch(detectCameras({filterVirtual: filterVirtualCameras, userAct: true}));
    }, [dispatch, filterVirtualCameras]);

    const handleUpdate = useCallback(() => {
        dispatch(camerasConnectOrUpdate());
    }, [dispatch]);

    const handleStop = useCallback(() => {
        setIsStoppingCameras(true);
        dispatch(closeCameras());
    }, [dispatch]);

    const handleRecommendExposure = useCallback(() => {
        dispatch(recommendExposureForAll());
    }, [dispatch]);

    return (
        <>
            <IconButton
                icon="scan-icon"
                onClick={handleDetect}
                tooltip
                tooltipText={isRecording ? t('stopRecordingFirst') : t('detectCameras')}
                tooltipPosition="pos-bottom"
                disabled={isRecording}
            />

            <IconButton
                icon="recommendexposure-icon"
                ariaLabel={t('recommendExposureAll')}
                onClick={handleRecommendExposure}
                tooltip
                tooltipText={isRecording ? t('stopRecordingFirst') : t('recommendExposureAll')}
                tooltipPosition="pos-bottom"
                disabled={connectedCameras.length === 0 || isLoading || isRecording || isStoppingCameras}
            />

            {connectedCameras.length === 0 ? (
                <ButtonSm
                    text={isLoading ? t('connecting') : t('connectCameras')}
                    iconClass={isLoading ? '' : ''}
                    onClick={handleUpdate}
                    textColor="text-black"
                    className={`secondary connection-idle-outline${isLoading ? ' disabled' : ''}`}
                    tooltip
                    tooltipText={t('connectCameras')}
                    tooltipPosition="pos-bottom-right"
                />
            ) : (
                <IconButton
                    icon={isStoppingCameras ? 'loader-icon' : 'stopstreaming-icon'}
                    onClick={handleStop}
                    tooltip
                    tooltipText={isRecording ? t('stopRecordingFirst') : t('closeAllCameras')}
                    tooltipPosition="pos-bottom-right"
                    disabled={isRecording || isStoppingCameras}
                />
            )}
        </>
    );
};
