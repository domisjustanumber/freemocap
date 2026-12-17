import React, {useEffect, useRef} from 'react';
import {selectCameras, shortCameraLabel} from '@skellycam/cameras';
import {useServer} from '@/services/server/server-context';
import {useAppSelector} from '@/store/hooks';

/** How often (ms) the rate and the statistics lines change. */
const UPDATE_INTERVAL_MS = 1000;

/**
 * The texts of a live camera tile, in the `bottomLeft` slot of the tile of @skellycam/cameras: the charuco line
 * (ADR-6GRW), the statistics line of the overlay and the camera line with the label of the camera list ("Cam <index> ·
 * <name>") and the drawn images per second (ADR-PKC9, ADR-RS8B). A long name ends with an ellipsis. They are in view pixels, so a letterbox does not move them. The lines change one time each
 * second, with no React render.
 */
export const CameraTileText: React.FC<{cameraId: string}> = ({cameraId}) => {
    const camera = useAppSelector(state => selectCameras(state).find(item => item.id === cameraId));
    const label = camera ? shortCameraLabel(camera) : cameraId;
    const {getFps, getOverlayStats, getCharucoStats} = useServer();
    const displayFpsRef = useRef<HTMLSpanElement>(null);
    const statsRef = useRef<HTMLDivElement>(null);
    const charucoRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const show = (element: HTMLElement | null, text: string | null) => {
            if (!element) return;
            element.hidden = text === null;
            element.textContent = text ?? '';
        };
        const update = () => {
            const fps = getFps(cameraId);
            if (displayFpsRef.current) displayFpsRef.current.textContent = fps !== null ? fps.toFixed(1) : '--';
            show(statsRef.current, getOverlayStats(cameraId));
            show(charucoRef.current, getCharucoStats(cameraId));
        };
        const intervalId = setInterval(update, UPDATE_INTERVAL_MS);
        return () => clearInterval(intervalId);
    }, [cameraId, getFps, getOverlayStats, getCharucoStats]);

    return (
        <div className="camera-view-stats br-1 font-mono">
            <div ref={charucoRef} hidden className="camera-view-stats-line"/>
            <div ref={statsRef} hidden className="camera-view-stats-line"/>
            <div className="camera-stats camera-view-stats-line camera-view-rates flex">
                <span className="camera-view-stats-dim camera-view-stats-name" title={label}>{label}</span>
                <span title="Decoded camera images per second; not the camera capture rate" className="camera-view-stats-frontend">
                    D:<span ref={displayFpsRef} className="camera-view-stats-num">--</span>
                </span>
                <span className="camera-view-stats-dim">fps</span>
            </div>
        </div>
    );
};
