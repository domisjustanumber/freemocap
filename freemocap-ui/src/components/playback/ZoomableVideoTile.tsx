import React, {useCallback, useRef} from 'react';
import {useTranslation} from 'react-i18next';
import clsx from 'clsx';
import {useZoomTransform} from '@skellycam/cameras';
import type {PlaybackController} from './usePlaybackController';

interface ZoomableVideoTileProps {
    videoId: string;
    streamUrl: string;
    filename: string;
    showOverlays: boolean;
    hasError: boolean;
    setVideoRef: PlaybackController['setVideoRef'];
    setFrameOverlayRef: PlaybackController['setFrameOverlayRef'];
}

export const ZoomableVideoTile: React.FC<ZoomableVideoTileProps> = ({
    videoId,
    streamUrl,
    filename,
    showOverlays,
    hasError,
    setVideoRef,
    setFrameOverlayRef,
}) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const registerVideo = useCallback((element: HTMLVideoElement | null): void => {
        setVideoRef(videoId, element);
    }, [videoId, setVideoRef]);
    const { zoomStyle, isZoomed, cursor, containerHandlers } = useZoomTransform(containerRef);
    const { t } = useTranslation();

    return (
        <div
            ref={containerRef}
            className={clsx("playback-video-tile w-full h-full overflow-hidden pos-rel", cursor !== 'auto' && `camera-zoom-${cursor}`)}
            style={zoomStyle}
            {...containerHandlers}
        >
            <div className={clsx("camera-zoom-content", isZoomed && "zoomed")}>
                <video playsInline muted
                    ref={registerVideo}
                    className="playback-video w-full h-full block"
                />
            </div>

            {hasError && (
                <div className="playback-video-error pos-abs inset-0 flex flex-col items-center justify-center gap-1 p-4 text-center z-5">
                    <span className="playback-video-error-title text sm">{t("videoPlaybackError")}</span>
                    <span className="text xs text-gray break-all">{filename}</span>
                </div>
            )}

            {showOverlays && (
                <>
                    <canvas width={210} height={18}
                        ref={(el) => setFrameOverlayRef(videoId, el)}
                        className="playback-frame-overlay pos-abs top-6 right-6 z-10"
                    />

                    <div title={filename} className="playback-filename-overlay pos-abs bottom-6 left-6 z-10">
                        {filename}
                    </div>

                </>
            )}
        </div>
    );
};

ZoomableVideoTile.displayName = 'ZoomableVideoTile';
