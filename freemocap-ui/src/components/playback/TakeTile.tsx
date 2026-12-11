// The tiles of a take in the shared player (ADR-BDY2): the same grid and zoom as the <video> tiles. The tile draws
// the camera label itself, so there is no filename badge. Each tile draws the tracked 2D points of the selected run
// for the row of its image (ADR-QCY3).
import React, {useEffect, useMemo, useRef} from 'react';
import ReactGridLayout, {noCompactor} from 'react-grid-layout';
import 'react-grid-layout/css/styles.css';
import 'react-resizable/css/styles.css';
import {useTranslation} from 'react-i18next';
import {Tile} from '@/player/index.ts';
import type {CameraState, TakePlayer, TileUpdate} from '@/player/index.ts';
import {useGridLayout} from '@/hooks/useGridLayout';
import {useZoomTransform} from '@/hooks/useZoomTransform';
import type {TakeController} from './useTakeController';
import {trackedPointsDraw, trackedPointsReader, type TrackedPoints, type TrackedPointsReader} from './tracked-points';

interface TakeTileProps {
    player: TakePlayer;
    camera: number;
    cameraState: CameraState;
    onDrawn: (camera: number) => void;
    /** null: no points (the switch is off, the data loads, or the take has no tracking run). */
    trackedPoints: TrackedPoints | null;
}

export const TakeTile: React.FC<TakeTileProps> = ({player, camera, cameraState, onDrawn, trackedPoints}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const tileRef = useRef<Tile | null>(null);
    const reader = useRef<TrackedPointsReader | null>(null);
    const {zoomWrapperStyle, cursor, containerHandlers} = useZoomTransform(containerRef);
    // the zoom state sets the cursor at run time
    const cursorStyle: React.CSSProperties = {cursor};

    useEffect(() => {
        const tile = new Tile(canvasRef.current!);
        const update = tile.update.bind(tile);
        // ready: a first image, or a mark or black where the camera has no image to show
        tile.update = async (u: TileUpdate) => {
            const result = await update(u);
            if (result === 'drawn' && (u.jpeg || u.mark || u.blank)) onDrawn(camera);
            return result;
        };
        tile.setOptions({draw: trackedPointsDraw(() => reader.current)});
        tileRef.current = tile;
        const detach = player.attachTile(camera, tile);
        return () => {detach(); tile.close(); tileRef.current = null;};
    }, [player, camera, onDrawn]);
    // new data or the switch: replace the reader and draw the shown image again
    useEffect(() => {
        reader.current = trackedPoints && trackedPointsReader(trackedPoints, cameraState);
        tileRef.current?.setOptions({});
    }, [trackedPoints, cameraState]);

    return (
        <div ref={containerRef} className="playback-video-tile w-full h-full overflow-hidden pos-rel" style={cursorStyle} {...containerHandlers}>
            <div style={zoomWrapperStyle}>
                <canvas ref={canvasRef} data-camera-label={cameraState.label} className="w-full h-full block"/>
            </div>
        </div>
    );
};

interface TakeGridProps {
    player: TakePlayer;
    controller: TakeController;
    manualColumns: number | null;
    resetKey: number;
}

export const TakeGrid: React.FC<TakeGridProps> = ({player, controller, manualColumns, resetKey}) => {
    const {t} = useTranslation();
    // the cameras of a take do not change after the open
    const cameras = useMemo(() => player.state.cameras, [player]);
    const ids = useMemo(() => cameras.map(c => c.name), [cameras]);
    const trackedPoints = controller.settings.showTrackedPoints ? controller.trackedPoints : null;
    const {containerRef, width, layout, gridHandlers, gridConfig} = useGridLayout({
        itemIds: ids, margin: [2, 2], manualColumns, resetKey, measureParent: true,
    });

    return (
        <div ref={containerRef} data-testid="take-grid" className="br-2 pos-rel overflow-hidden w-full h-full">
            <ReactGridLayout width={width} layout={layout} gridConfig={gridConfig} dragConfig={{enabled: true}}
                resizeConfig={{enabled: true}} compactor={noCompactor} {...gridHandlers}>
                {cameras.map((c, i) => (
                    <div key={c.name} className="video-feed-tile overflow-hidden br-1">
                        <TakeTile player={player} camera={i} cameraState={c} onDrawn={controller.tileDrawn} trackedPoints={trackedPoints}/>
                    </div>
                ))}
            </ReactGridLayout>
            {!controller.allReady && (
                <div className="pos-abs bottom-0 left-0 right-0 z-10 text-center">
                    <p className="text sm m-0">{t('loadingVideos', {ready: controller.videosReady, total: cameras.length})}</p>
                </div>
            )}
        </div>
    );
};
