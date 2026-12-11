import React, {memo, useEffect, useMemo, useRef} from 'react';
import {useServer} from '@/services/server/ServerContextProvider';
import {useZoomTransform} from '@/hooks/useZoomTransform';
import {Tile} from '@/player/index.ts';
import {cameraLabel} from '@/store/slices/cameras/cameras-types';

interface CameraViewProps {
    cameraIndex: number;
    cameraId: string;
    scale?: number;
    maxWidth?: boolean;
}

/** How often (ms) to update the FPS display text. 4Hz is plenty for a number readout. */
const FPS_UPDATE_INTERVAL_MS = 1000;

/**
 * CameraView component - the shared tile of the skellycam player on a canvas, for a single camera feed.
 * The tile draws the image and the overlay; its own texts stay off, because this view shows the camera
 * name, the rates and the statistics of the overlay.
 * Wrapped in memo to prevent re-renders when props haven't changed.
 * FPS display uses direct DOM manipulation via a low-frequency setInterval
 * instead of a per-component requestAnimationFrame loop.
 *
 * Zoom is provided by useZoomTransform (scroll-to-zoom, drag-to-pan, pinch-to-zoom).
 */
export const CameraView: React.FC<CameraViewProps> = memo(({cameraIndex, cameraId, scale, maxWidth }) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const displayFpsRef = useRef<HTMLSpanElement>(null);
    const serverFpsRef = useRef<HTMLSpanElement>(null);
    const statsRef = useRef<HTMLDivElement>(null);
    const charucoRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const { attachTile, getFps, getServerFps, getOverlayStats, getCharucoStats } = useServer();

    const { zoomWrapperStyle, cursor, containerHandlers } = useZoomTransform(containerRef);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !cameraId) return;
        const tile = new Tile(canvas);
        const detach = attachTile(cameraId, tile, canvas);
        return () => {detach(); tile.close();};
    }, [cameraId, attachTile]);

    // Update FPS displays at a low frequency via setInterval
    useEffect(() => {
        const updateFps = () => {
            const displayFps = getFps(cameraId);
            if (displayFpsRef.current) {
                displayFpsRef.current.textContent = displayFps !== null
                    ? `${displayFps.toFixed(1)}`
                    : '--';
            }
            const srvFps = getServerFps();
            if (serverFpsRef.current) {
                serverFpsRef.current.textContent = srvFps !== null
                    ? `${srvFps.toFixed(1)}`
                    : '--';
            }
            // the statistics of the overlay, in view pixels: a zoom or a letterbox does not move them (ADR-PKC9)
            const stats = getOverlayStats(cameraId);
            if (statsRef.current) {
                statsRef.current.hidden = stats === null;
                statsRef.current.textContent = stats ?? '';
            }
            // the charuco line, above the statistics, while the charuco detector of the real-time pipeline runs (ADR-6GRW)
            const charuco = getCharucoStats(cameraId);
            if (charucoRef.current) {
                charucoRef.current.hidden = charuco === null;
                charucoRef.current.textContent = charuco ?? '';
            }
        };

        const intervalId = setInterval(updateFps, FPS_UPDATE_INTERVAL_MS);
        return () => clearInterval(intervalId);
    }, [cameraId, getFps, getServerFps, getOverlayStats, getCharucoStats]);

    // The tile sizes the canvas buffer to this CSS size and fits the image in it (contain).
    const canvasStyle = useMemo((): React.CSSProperties => {
        if (!maxWidth && scale !== undefined && scale !== 1.0) {
            return { width: `${scale * 100}%`, height: `${scale * 100}%`, display: 'block' };
        }
        return { width: '100%', height: '100%', display: 'block' };
    }, [scale, maxWidth]);

    return (
        <div
            ref={containerRef}
            className="camera-view w-full h-full flex flex-col items-center justify-center pos-rel overflow-hidden"
            style={{cursor}}
            {...containerHandlers}
        >
            <div style={zoomWrapperStyle}>
                <canvas
                    ref={canvasRef}
                    style={canvasStyle}
                />
            </div>
            <div className="camera-view-stats pos-abs bottom-8 left-8 br-1 font-mono">
                <div ref={charucoRef} hidden className="camera-view-stats-line"/>
                <div ref={statsRef} hidden className="camera-view-stats-line"/>
                <div className="camera-stats camera-view-stats-line camera-view-rates flex">
                    <span className="camera-view-stats-dim">{`${cameraLabel(cameraIndex)} - ${cameraId}`}</span>
                    <span title="Decoded camera images per second; not the camera capture rate" className="camera-view-stats-frontend">
                        D:<span ref={displayFpsRef} className="camera-view-stats-num">--</span>
                    </span>
                    <span title="Camera-group frames delivered by the server per second; not the camera capture rate" className="camera-view-stats-backend">
                        S:<span ref={serverFpsRef} className="camera-view-stats-num">--</span>
                    </span>
                    <span className="camera-view-stats-dim">fps</span>
                </div>
            </div>
        </div>
    );
}, (prevProps, nextProps) => {
    return prevProps.cameraId === nextProps.cameraId &&
        prevProps.scale === nextProps.scale &&
        prevProps.maxWidth === nextProps.maxWidth;
});

CameraView.displayName = 'CameraView';
