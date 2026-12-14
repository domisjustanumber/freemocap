import ButtonSm from "@/components/ui-components/ButtonSm";
import OpenInVSCode from './OpenInVSCode';
import {fetchPlaybackBundle, selectPlaybackBundle} from '@/store/slices/playback-data/playback-data-slice';
import React, {useCallback, useEffect, useState} from 'react';
import {Footer} from '@/components/ui-components/Footer';
import ErrorBoundary from '@/components/common/ErrorBoundary';
import {PlaybackControls} from '@/components/playback/PlaybackControls';
import type {PlaybackSurface} from '@/components/playback/useTakeController';
import {PlaybackPanes} from '@/components/playback/PlaybackPanes';
import {PlaybackMain} from '@/components/playback/PlaybackMain';
import {loadsForTrackedPoints} from '@/components/playback/tracked-points';
import {hasTakeBridge} from '@/components/playback/take-route';
import {serverUrls} from '@/constants/server-urls';
import {isLocalHost} from '@/services/server/certification-hand-in';
import {usePlaybackContext} from '@/components/playback/PlaybackContext';
import {useElectronIPC} from '@/services';
import {useTranslation} from 'react-i18next';
import type {CameraSettings} from '@/pages/StreamingViewPage';
import {GridSettingsOverlay} from "@/components/ui-components/GridSettingsOverlay";
import IconButton from "@/components/ui-components/IconButton";
import {ThreeJsCanvas} from "@/components/viewport3d/ThreeJsCanvas";
import type {PlaybackManifest} from '@/services/recording/playback-data';
import {pathForDisplay} from '@/services/recording/recording-location';
import {useAppDispatch, useAppSelector} from "@/store";
import {
    selectActiveRecordingBaseDirectory,
    selectActiveRecordingFullPath,
    selectActiveRecordingName,
} from "@/store/slices/active-recording/active-recording-slice";

const RecordingPlaybackSession: React.FC = () => {
    const {t} = useTranslation();
    const {api} = useElectronIPC();
    const ctx = usePlaybackContext();
    const activeRecordingPath = useAppSelector(selectActiveRecordingFullPath);
    const activeRecordingName = useAppSelector(selectActiveRecordingName);
    const activeRecordingBaseDirectory = useAppSelector(selectActiveRecordingBaseDirectory);

    const [settings, setSettings] = useState<CameraSettings>({
        columns: null,
        show3dView: true,
        layoutDirection: 'horizontal',
    });
    const [resetKey, setResetKey] = useState<number>(0);

    const isHorizontal = settings.layoutDirection === 'horizontal';

    const recordingPath = activeRecordingPath;
    const shownPath = recordingPath && pathForDisplay(recordingPath);
    const recordingFps = ctx?.recordingFps;
    const onFrameChange = ctx?.onFrameChange;
    const availableSources = ctx?.availableSources ?? null;
    const selectedSource = ctx?.selectedSource ?? null;
    const setSelectedSource = ctx?.setSelectedSource;

    const [folderError, setFolderError] = useState<string | null>(null);
    const handleOpenFolder = useCallback(async (): Promise<void> => {
        setFolderError(null);
        try {
            if (!recordingPath || !api) throw new Error("Opening folders requires a selected recording in the desktop app");
            await api.fileSystem.openFolder.mutate({path: recordingPath});
        } catch (err) {
            setFolderError(err instanceof Error ? err.message : String(err));
        }
    }, [recordingPath, api]);

    const handleSettingsChange = useCallback((partial: Partial<CameraSettings>) => {
        setSettings((prev) => ({...prev, ...partial}));
    }, []);

    const handleResetLayout = useCallback(() => {
        setResetKey((v) => v + 1);
    }, []);

    const dispatch = useAppDispatch();
    const bundle = useAppSelector(selectPlaybackBundle(activeRecordingName, activeRecordingBaseDirectory));
    // "Annotated" plays the files of the run that the viewport shows, never the files of another run (ADR-G859).
    const [shownRunId, setShownRunId] = useState<number | null>(null);
    const annotatedRuns = bundle?.videos.annotatedRuns ?? {};
    const showsRunAnnotated = selectedSource === 'annotated' && shownRunId !== null;
    const loadedVideos = showsRunAnnotated ? annotatedRuns[shownRunId]?.videos ?? [] : ctx?.loadedVideos ?? [];
    // The switch offers "Annotated" when one run has a valid set; the chosen run can have none.
    const switchSources = availableSources && Object.values(annotatedRuns).some(set => set.available && set.valid)
        ? {...availableSources, annotated: {available: true, valid: true, video_count: 0, videos: []}} : availableSources;

    const totalSize = loadedVideos.reduce((sum, v) => sum + v.sizeBytes, 0);
    const monoFont = '"JetBrains Mono", "Fira Code", "SF Mono", monospace';
    const recordingName = recordingPath ? recordingPath.split(/[\\/]/).pop() || recordingPath : t('noVideosLoaded');

    const videoEntries = loadedVideos.map((v) => ({
        videoId: v.videoId,
        filename: v.filename,
        streamUrl: v.streamUrl,
        sizeBytes: v.sizeBytes,
    }));

    const [readyManifest, setReadyManifest] = useState<PlaybackManifest | null>(null);
    const onDataReady = useCallback((manifest: PlaybackManifest, ready: boolean) => {
        setReadyManifest(current => ready ? manifest : current === manifest ? null : current);
    }, []);
    const playbackReady = !settings.show3dView || !bundle?.manifest || readyManifest === bundle.manifest;
    const reloadManifest = useCallback((): void => {
        if (activeRecordingName) void dispatch(fetchPlaybackBundle({recordingId: activeRecordingName, recordingParentDirectory: activeRecordingBaseDirectory}));
    }, [dispatch, activeRecordingName, activeRecordingBaseDirectory]);
    const controllerArgs = {
        playbackReady,
        bundle, reloadManifest,
        videos: videoEntries,
        recordingId: activeRecordingName,
        recordingParentDirectory: activeRecordingBaseDirectory,
        onFrameChange,
    };
    // A new recording (a skellycam take) opens in the shared player only in Electron, for the synchronized videos of a
    // local server; each other case, and a take that does not open, stays on the <video> player (ADR-BDY2).
    const takeEligible = hasTakeBridge() && selectedSource === 'synchronized' && isLocalHost(serverUrls.getHost());

    const renderBody = (controller: PlaybackSurface, grid: React.ReactNode): React.ReactNode => <>

                        <div className="playback-mode-below-main p-1 flex flex-col flex-1 min-h-0">
                            <PlaybackMain show3dView={settings.show3dView} direction={settings.layoutDirection}
                                panelsKey={`main-panels-${resetKey}-${settings.layoutDirection}`} grid={grid}
                                viewport={<ThreeJsCanvas calibration={bundle?.calibration ?? null}/>}
                                provider={{
                                    recordingId: activeRecordingName,
                                    recordingParentDirectory: activeRecordingBaseDirectory,
                                    getRecordingTime: controller.getRecordingTime,
                                    mediaAvailable: videoEntries.length > 0,
                                    manifest: controller.manifest,
                                    reloadManifest: controller.reloadManifest,
                                    onPlaybackRun: controller.setPlaybackRun,
                                    onRunShown: setShownRunId,
                                    onDataReady,
                                    onTrackedPoints: controller.setTrackedPoints,
                                    // the tiles of a take keep their tracked points with the 3D view hidden (ADR-QCY3)
                                    load: settings.show3dView || loadsForTrackedPoints(controller),
                                }}/>
                        </div>

                        {controller.error && <p role="alert" className="text-error">{controller.error}</p>}
                        <PlaybackControls
                            playbackReady={playbackReady}
                            isPlaying={controller.isPlaying}
                            currentTime={controller.currentTime}
                            duration={controller.duration}
                            playbackRate={controller.playbackRate}
                            currentFrame={controller.currentFrame}
                            seekFrame={controller.seekFrame}
                            totalFrames={controller.totalFrames}
                            getCachedFrames={controller.getCachedFrames}
                            getDisplayFps={controller.getDisplayFps}
                            fps={controller.fps}
                            recordingFps={recordingFps}
                            settings={controller.settings}
                            onSettingsChange={controller.setSettings}
                            onPlayPause={controller.handlePlayPause}
                            onSeekDrag={controller.handleSeekDrag}
                            onSeekCommit={controller.handleSeekCommit}
                            onFrameStep={controller.handleFrameStep}
                            onPlaybackRateChange={controller.handlePlaybackRateChange}
                            onSeekToStart={controller.handleSeekToStart}
                            onSeekToEnd={controller.handleSeekToEnd}
                            isLooping={controller.isLooping}
                            onToggleLoop={controller.handleToggleLoop}
                            availableSources={switchSources}
                            selectedSource={selectedSource}
                            onSourceChange={setSelectedSource}
                        />
    </>;

    return (
        <div className="playback-mode-main-container flex flex-col flex-1 min-h-0 pos-rel">
            <GridSettingsOverlay
                settings={settings}
                onSettingsChange={handleSettingsChange}
            />

            <div className="flex flex-col flex-1 overflow-hidden">
                <ErrorBoundary>
                    <div className="flex flex-col pos-rel flex-1 min-h-0">
                        <div className="playback-mode-top-mid-bar flex flex-row items-center gap-1 flex-wrap  p-2">
                            <div className="flex flex-col min-w-0 flex-1 overflow-hidden">
                                <p className="text md m-0 truncate" title={shownPath ?? undefined}>{recordingName}</p>
                                {shownPath && <span className="recording-path-preview recording-path-tail text sm" title={shownPath}>
                                    <bdi dir="ltr">{shownPath}</bdi>
                                </span>}
                            </div>
                            <ButtonSm iconClass="subfolder-icon" buttonType="secondary"
                                text="Open recording folder" disabled={!recordingPath || !api}
                                title={shownPath ?? 'Select a recording'}
                                onClick={() => void handleOpenFolder()}/>
                            <OpenInVSCode recordingPath={recordingPath ?? null}/>


                            <div className="flex-1"/>

                            <span title={t('cameraStreams')} className="tag text sm">
                                {t('cameraCount', {count: loadedVideos.length})}
                            </span>

                            {totalSize > 0 && (
                                <span title={t('totalRecordingSize')} className="tag text sm">
                                    {formatBytes(totalSize)}
                                </span>
                            )}

                            {recordingFps != null && recordingFps > 0 && (
                                <span title={t('recordingCaptureFps')} className="tag text sm">
                                    rec: {recordingFps.toFixed(2)} fps
                                </span>
                            )}
                        </div>

                        {bundle?.errors.length ? <details className="playback-resource-errors">
                            <summary className="text-error">{bundle.errors.length} recording resource{bundle.errors.length === 1 ? '' : 's'} could not load — show details</summary>
                            <div className="playback-resource-error-details">
                                {bundle.errors.map((failure, index) => <section key={index}>
                                    <strong>{failure.resource}: {failure.item}</strong>
                                    <pre>{failure.message}</pre>
                                </section>)}
                            </div>
                        </details> : null}
                        {folderError && <p role="alert" className="text-error">{folderError}</p>}
                        {showsRunAnnotated && !loadedVideos.length && <p role="status" data-testid="no-annotated-videos" className="text sm p-2">
                            Run {shownRunId} has no annotated videos.</p>}
                        <PlaybackPanes folder={recordingPath} eligible={takeEligible} args={controllerArgs}
                            manualColumns={settings.columns} resetKey={resetKey} render={renderBody}/>
                    </div>
                </ErrorBoundary>
            </div>
        </div>
    );
};

function formatBytes(bytes: number): string {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${(bytes / Math.pow(k, i)).toFixed(i > 1 ? 1 : 0)} ${units[i]}`;
}

export default RecordingPlaybackSession;


