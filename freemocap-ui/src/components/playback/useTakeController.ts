// The controller of a take in the shared player (ADR-BDY2): the same surface as usePlaybackController, so the
// controls, the timeline and the 3D viewport do not change. The player module holds the clock and the tiles.
import {useCallback, useEffect, useRef, useState} from 'react';
import type {PlayerState, TakePlayer} from '@/player/index.ts';
import type {VideoEntry} from '@/services/recording/browser-video';
import type {PlaybackRun, PlaybackMedia} from '@/services/recording/playback-data';
import type {PlaybackBundle} from '@/store/slices/playback-data/playback-data-slice';
import type {PlaybackSettings} from './SyncedVideoPlayer';
import type {PlaybackController} from './usePlaybackController';
import {openIfTake} from './take-route';
import type {TrackedPoints} from './tracked-points';

/** The part of a controller that the controls, the timeline, the status and the viewport read. */
export type PlaybackSurface = Omit<PlaybackController, 'setVideoRef' | 'setFrameOverlayRef' | 'currentFrameRef' | 'erroredVideos' | 'isSeeking'
    | 'handleSeekDrag' | 'handleSeekCommit' | 'handlePlaybackRateChange'> & {
    handleSeekDrag: (frame: number) => void;
    handleSeekCommit: (frame: number) => void;
    handlePlaybackRateChange: (rate: number) => void;
    /** Only a take has it: the 3D data load gives the tracked 2D points of the selected run (ADR-QCY3). */
    setTrackedPoints?: (points: TrackedPoints | null) => void;
};

// shortcut: no buffer bar and no measured display rate for a take ("—"); add them if the player reports them
const noFrames = (): number[] => [];

interface UseTakeControllerArgs {
    player: TakePlayer;
    videos: VideoEntry[];
    bundle: Pick<PlaybackBundle, 'manifest' | 'media' | 'videos'> | null;
    reloadManifest: () => void;
    onFrameChange?: (frame: number) => void;
    playbackReady?: boolean;
}

export function useTakeController({player, videos, bundle, reloadManifest, onFrameChange, playbackReady = true}: UseTakeControllerArgs) {
    const [state, setState] = useState<PlayerState>(player.state);
    const [error, setError] = useState<string | null>(null);
    const [drawn, setDrawn] = useState(new Set<number>());
    const [settings, setSettings] = useState<PlaybackSettings>({showOverlays: true, showTrackedPoints: true, timestampFormat: 'seconds'});
    const [trackedPoints, setTrackedPoints] = useState<TrackedPoints | null>(null);
    const [media, setMedia] = useState<PlaybackMedia[]>([]);
    const drag = useRef<{wasPlaying: boolean} | null>(null);
    const onFrameChangeRef = useRef(onFrameChange); onFrameChangeRef.current = onFrameChange;

    useEffect(() => {
        setState(player.state); setError(null); setDrawn(new Set()); drag.current = null;
        const off = [
            player.on('state', e => setState(e.state)),
            player.on('frame', e => onFrameChangeRef.current?.(e.state.frame)),
            player.on('error', e => setError(e.error?.message ?? 'read error')),
        ];
        return () => off.forEach(f => f());
    }, [player]);
    useEffect(() => {player.setTileOptions({showLabel: settings.showOverlays, timeFormat: settings.timestampFormat});}, [player, settings]);
    useEffect(() => {if (!playbackReady) player.pause();}, [player, playbackReady]);
    useEffect(() => {setMedia(bundle?.media ?? []);}, [bundle]);

    // the same leader as usePlaybackController: the timeline of the first video of the shown source
    const source = Object.entries(bundle?.videos.sources ?? {}).find(([, value]) => value.videos.some(video => video.streamUrl === videos[0]?.streamUrl));
    const leader = media.find(item => item.video_source === source?.[0] && item.video_filename === videos[0]?.filename);
    // The displayed rate: the frame changes that a screen refresh sees in each 500 ms, as the video controller counts shown frames.
    const measuredFps = useRef<number | null>(null);
    useEffect(() => {
        let request = 0, count = 0, last = player.state.frame, start = performance.now();
        const tick = (now: number): void => {
            if (player.state.frame !== last) {count++; last = player.state.frame;}
            if (now - start >= 500) {measuredFps.current = player.state.playing ? count * 1000 / (now - start) : null; count = 0; start = now;}
            request = requestAnimationFrame(tick);
        };
        request = requestAnimationFrame(tick);
        return () => {cancelAnimationFrame(request); measuredFps.current = null;};
    }, [player]);
    const getDisplayFps = useCallback(() => measuredFps.current, []);
    // player.state is new at each tick of the clock; the frame event comes only each 200 ms, too slow for the viewport
    const getRecordingTime = useCallback(() => leader?.timeline.timestamps_s[player.state.frame] ?? null, [leader, player]);
    const setPlaybackRun = useCallback((run: PlaybackRun): void => {
        const saved = new Map(run.media.map(item => [JSON.stringify([item.video_source, item.video_filename]), item]));
        setMedia((bundle?.media ?? []).map(item => saved.get(JSON.stringify([item.video_source, item.video_filename])) ?? item));
    }, [bundle]);
    const tileDrawn = useCallback((camera: number) => setDrawn(d => (d.has(camera) ? d : new Set(d).add(camera))), []);

    const handlePlayPause = useCallback((): void => {
        if (!playbackReady) return;
        if (player.state.playing) player.pause(); else player.play();
    }, [player, playbackReady]);
    // a drag pauses the player and the release plays again when it played before the drag
    const handleSeekDrag = useCallback((frame: number): void => {
        if (!drag.current) {drag.current = {wasPlaying: player.state.playing}; player.pause();}
        player.seekFrame(frame);
    }, [player]);
    const handleSeekCommit = useCallback((frame: number): void => {
        player.seekFrame(frame);
        if (drag.current?.wasPlaying && playbackReady) player.play();
        drag.current = null;
    }, [player, playbackReady]);
    const handleFrameStep = useCallback((delta: number): void => player.step(delta), [player]);
    const handleSeekToStart = useCallback((): void => player.seekFrame(0), [player]);
    const handleSeekToEnd = useCallback((): void => {player.pause(); player.seekFrame(player.state.frameCount - 1);}, [player]);
    const handlePlaybackRateChange = useCallback((rate: number): void => player.setSpeed(rate), [player]);
    const handleToggleLoop = useCallback((): void => player.setLoop(!player.state.loop), [player]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent): void => {
            if (event.target instanceof HTMLElement && (event.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(event.target.tagName))) return;
            switch (event.key) {
                case ' ': event.preventDefault(); handlePlayPause(); break;
                case 'ArrowLeft': event.preventDefault(); handleFrameStep(-1); break;
                case 'ArrowRight': event.preventDefault(); handleFrameStep(1); break;
                case 'Home': event.preventDefault(); handleSeekToStart(); break;
                case 'End': event.preventDefault(); handleSeekToEnd(); break;
            }
        };
        window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
    }, [handlePlayPause, handleFrameStep, handleSeekToStart, handleSeekToEnd]);

    const cameraCount = state.cameras.length;
    return {
        manifest: bundle?.manifest ?? null, setPlaybackRun, reloadManifest, error, getRecordingTime,
        getCachedFrames: noFrames, getDisplayFps,
        seekFrame: state.frame, isPlaying: state.playing, currentFrame: state.frame, totalFrames: state.frameCount,
        duration: state.lastTime / 1e9, playbackRate: state.speed, fps: state.nominalFps || 30, currentTime: state.time / 1e9,
        settings, isLooping: state.loop, videosReady: drawn.size, allReady: cameraCount > 0 && drawn.size >= cameraCount,
        setSettings, handlePlayPause, handleSeekDrag, handleSeekCommit, handleFrameStep, handlePlaybackRateChange,
        handleSeekToStart, handleSeekToEnd, handleToggleLoop, tileDrawn, trackedPoints, setTrackedPoints,
    } satisfies PlaybackSurface & {tileDrawn: (camera: number) => void; trackedPoints: TrackedPoints | null};
}
export type TakeController = ReturnType<typeof useTakeController>;

/** The route of the shown recording, decided again at each change of folder or eligibility: the opened player, or
 * null with the reason of a failed open (null for a folder that is no take). Undefined while the open runs. An open
 * that a newer change made obsolete is closed and ignored. The route closes its player when it changes. */
export function useTakeRoute(folder: string | null, eligible: boolean): {player: TakePlayer | null; note: string | null} | undefined {
    const key = JSON.stringify([folder, eligible]);
    const [route, setRoute] = useState<{key: string; player: TakePlayer | null; note: string | null} | null>(null);
    useEffect(() => {
        if (!folder || !eligible) return;
        let gone = false;
        let opened: TakePlayer | null = null;
        void openIfTake(folder).then(result => {
            if ('player' in result) {
                if (gone) {void result.player.close(); return;}
                opened = result.player;
            }
            if (!gone) setRoute({key, player: opened, note: 'reason' in result ? result.reason : null});
        });
        return () => {gone = true; void opened?.close();};
    }, [key, folder, eligible]);
    if (!folder || !eligible) return {player: null, note: null};
    return route?.key === key ? route : undefined;
}
