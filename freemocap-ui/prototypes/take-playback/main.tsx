/** Harness of e2e/take-playback.spec.ts: the app's pane switch, take controller, tiles and controls, with no server. */
import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import '../../src/i18n';
import '../../src/styles/App.css';
import '../../src/styles/playback.css';
import '@skellycam/style/styles/color.css';
import {PlaybackPanes} from '../../src/components/playback/PlaybackPanes';
import {PlaybackControls} from '../../src/components/playback/PlaybackControls';
import {hasTakeBridge} from '../../src/components/playback/take-route';
import type {PlaybackSurface} from '../../src/components/playback/useTakeController';
import type {PlaybackBundle} from '../../src/store/slices/playback-data/playback-data-slice';

const params = new URLSearchParams(location.search);
const FRAMES = Number(params.get('frames') ?? 30);
const filename = 'camera_0.mkv';
const videos = [{videoId: filename, filename, sizeBytes: 1, streamUrl: `${location.origin}/no-media/${filename}`}];
/** timestamps_s of the leader: k/30 + 0.5 s, so a wrong frame index gives another value */
const bundle = {manifest: null, media: [{video_source: 'synchronized', video_filename: filename, nominal_fps: 30,
    timeline: {sensor_group: 'cameras', source: 'camera_0', frame_numbers: Array.from({length: FRAMES}, (_, k) => k),
        timestamps_s: Array.from({length: FRAMES}, (_, k) => k / 30 + 0.5)}}],
    videos: {sources: {synchronized: {available: true, valid: true, videoCount: 1, videos}}}} as unknown as PlaybackBundle;

function Probe({controller}: {controller: PlaybackSurface}): null {
    useEffect(() => {(window as unknown as {probe: PlaybackSurface}).probe = controller;});
    return null;
}

function Harness(): React.JSX.Element {
    const [folder, setFolder] = useState<string | null>(null);
    useEffect(() => {(window as unknown as {setFolder: typeof setFolder}).setFolder = setFolder;}, []);
    const render = (controller: PlaybackSurface, grid: React.ReactNode) => <>
        <Probe controller={controller}/>
        <div style={{width: 800, height: 400}}>{grid}</div>
        <PlaybackControls {...controller} onSettingsChange={controller.setSettings}
            onPlayPause={controller.handlePlayPause} onSeekDrag={controller.handleSeekDrag}
            onSeekCommit={controller.handleSeekCommit} onFrameStep={controller.handleFrameStep}
            onPlaybackRateChange={controller.handlePlaybackRateChange} onSeekToStart={controller.handleSeekToStart}
            onSeekToEnd={controller.handleSeekToEnd} onToggleLoop={controller.handleToggleLoop}/>
        <output id="error">{controller.error}</output>
    </>;
    return <>
        <output id="folder">{folder}</output>
        <PlaybackPanes folder={folder} eligible={hasTakeBridge()} render={render} manualColumns={null} resetKey={0}
            args={{videos, bundle, recordingId: folder, recordingParentDirectory: null, reloadManifest: () => undefined}}/>
    </>;
}
createRoot(document.getElementById('root')!).render(<React.StrictMode><Harness/></React.StrictMode>);
