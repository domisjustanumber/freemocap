import {createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {serverUrls} from '@/constants/server-urls';
import ButtonSm from '@/components/ui-components/ButtonSm';
import {KeypointsSourceProvider, type KeypointsSource, type KeypointsFrame, type KeypointsCallback, type ModelsCallback, type ModelFramesCallback} from './KeypointsSourceContext';
import type {ModelDefinition} from '@/services/server/transport/message-contract';
import type {ResolvedModelFrame} from '@/services/server/transport/frame-types';
import {prepareRecordedKeypoints, prepareRecordedModelFrame, RecordingChannelKind, type PlaybackManifest, type PlaybackChannelData, type PlaybackRun} from '@/services/recording/playback-data';

import {PlaybackLoadResultSchema} from '@/services/recording/playback-parquet-messages';
import {TrackedPointRunsSchema, type TrackedPointChannel, type TrackedPoints} from '@/components/playback/tracked-points';
import {RecordingSelectionContext, type RecordingSelection} from './RecordingSelectionContext';

interface PlaybackState {models: ModelDefinition[]; frames: ResolvedModelFrame[]; points: KeypointsFrame | null}

// The status line and the texts of the data load: only RecordingPlaybackPanel shows them, in the 3D panel.
const StatusContext = createContext<ReactNode>(null);

/** The 3D panel of a recording: the status of the data load above `children` (the canvas). */
export function RecordingPlaybackPanel({children}: {children: ReactNode}): React.ReactElement {
    return <div className="flex flex-col h-full">
        {useContext(StatusContext)}
        <div className="flex-1 min-h-0 pos-rel">
        {children}
        </div>
    </div>;
}

export function RecordingPlaybackProvider({recordingId, recordingParentDirectory, getRecordingTime, mediaAvailable, manifest, reloadManifest, onPlaybackRun, onRunShown, onDataReady, onTrackedPoints, load = true, children}: {
    recordingId: string | null; recordingParentDirectory: string | null | undefined;
    getRecordingTime: () => number | null; mediaAvailable: boolean; children: ReactNode;
    manifest: PlaybackManifest | null; reloadManifest: () => void; onPlaybackRun: (run: PlaybackRun) => void;
    /** The run that the viewport shows, or null with no run: "Annotated" plays the files of this run. */
    onRunShown?: (runId: number | null) => void;
    onDataReady?: (manifest: PlaybackManifest, ready: boolean) => void;
    /** The tracked 2D points of the selected run for the tiles of a take; null while the data loads. */
    onTrackedPoints?: (points: TrackedPoints | null) => void;
    /** false: a manifest that is not loaded yet does not load; the data that is loaded stays (ADR-QCY3). */
    load?: boolean;
}): React.ReactElement {
    // the last manifest that `load` asked for: a change of `load` alone never loads again or drops the data
    const [wanted, setWanted] = useState<PlaybackManifest | null>(null);
    useEffect(() => {if (load) setWanted(manifest);}, [load, manifest]);
    const loadable = wanted === manifest;
    const [runId, setRunId] = useState<number | null>(null);
    const [group, setGroup] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [loaded, setLoaded] = useState<{manifest: PlaybackManifest; runs: Record<string, PlaybackChannelData[]>;
        overlays: Record<string, TrackedPointChannel[]>} | null>(null);
    const [dataTime, setDataTime] = useState(0);
    const [dataPlaying, setDataPlaying] = useState(false);
    const dataTimeRef = useRef(0);
    const state = useRef<PlaybackState>({models: [], frames: [], points: null});
    const modelSubscribers = useRef(new Set<ModelsCallback>());
    const frameSubscribers = useRef(new Set<ModelFramesCallback>());
    const pointSubscribers = useRef(new Set<KeypointsCallback>());
    const run = manifest?.runs.find(item => item.run_id === runId);
    const clock = run?.timelines.find(item => item.sensor_group === group && item.source === `timing:${group}`);
    const groups = useMemo(() => [...new Set(run?.channels.map(channel => channel.sensor_group) ?? [])], [run]);
    const baseUrl = recordingId ? serverUrls.recordingResource(recordingId) : null;
    const parameters = new URLSearchParams();
    if (recordingParentDirectory) parameters.set('recording_parent_directory', recordingParentDirectory);
    const query = parameters.toString();

    useEffect(() => {
        if (!manifest) return;
        onDataReady?.(manifest, false);
        return () => onDataReady?.(manifest, false);
    }, [manifest, loaded, run, clock, error, onDataReady]);

    useEffect(() => {
        setError(null);
        state.current = {models: [], frames: [], points: null};
        modelSubscribers.current.forEach(callback => callback([]));
        frameSubscribers.current.forEach(callback => callback([]));
        pointSubscribers.current.forEach(callback => callback({pointNames: [], interleaved: new Float32Array()}));
        if (!manifest) return;
        const selected = manifest.runs.find(item => item.run_id === manifest.selected_run_id);
        if (!selected) {setError('Selected recording result is missing'); return;}
        setRunId(selected.run_id); setGroup(selected.channels[0]?.sensor_group ?? '');
        setDataPlaying(false);
    }, [manifest]);

    useEffect(() => {if (run) onPlaybackRun(run);}, [run, onPlaybackRun]);
    useEffect(() => {onRunShown?.(run?.run_id ?? null);}, [run, onRunShown]);
    // the tiles of a take show the points of the run that this viewport shows (ADR-QCY3)
    useEffect(() => {
        if (!run || !onTrackedPoints || loaded?.manifest !== manifest) return;
        onTrackedPoints({run, channels: loaded.overlays[run.run_id] ?? []});
        return () => onTrackedPoints(null);
    }, [run, loaded, manifest, onTrackedPoints]);

    // Decode once per manifest; seeking and selecting a run reuse the retained arrays.
    useEffect(() => {
        setLoaded(null);
        if (!manifest || !baseUrl || !loadable) return;
        const parameters = new URLSearchParams(query);
        parameters.set('revision', manifest.revision);
        const worker = new Worker(new URL('../../services/recording/playback-parquet.worker.ts', import.meta.url), {type: 'module'});
        worker.onmessage = (event: MessageEvent<unknown>) => {
            try {
                const result = PlaybackLoadResultSchema.parse(event.data);
                if (!result.success) throw new Error(result.message);
                const overlays = TrackedPointRunsSchema.parse((event.data as {overlays?: unknown}).overlays ?? {});
                setLoaded({manifest, runs: result.runs, overlays});
            } catch (failure) {
                setError(failure instanceof Error ? failure.message : String(failure));
            } finally {
                worker.terminate();
            }
        };
        worker.onerror = event => {
            setError(event.message || 'Unable to decode recording data');
            worker.terminate();
        };
        worker.postMessage({url: `${baseUrl}/parquet?${parameters}`, manifest});
        return () => {
            worker.onmessage = null; worker.onerror = null;
            worker.terminate();
        };
    }, [manifest, baseUrl, query, loadable]);

    useEffect(() => {
        if (!run || !manifest || !group) return;
        state.current = {models: run.models, frames: [], points: null};
        modelSubscribers.current.forEach(callback => callback(run.models));
        frameSubscribers.current.forEach(callback => callback([]));
        pointSubscribers.current.forEach(callback => callback({pointNames: [], interleaved: new Float32Array()}));
        if (!clock?.timestamps_s.length) {setError('Recording has no synchronized timeline for this group'); return;}
        if (loaded?.manifest !== manifest) return;
        const channels = loaded.runs[run.run_id];
        if (!channels) {setError('Selected recording samples are missing'); return;}
        let modelReaders: Array<(time: number) => ResolvedModelFrame>;
        let pointReader: ReturnType<typeof prepareRecordedKeypoints>;
        try {
            modelReaders = run.models.map(model => prepareRecordedModelFrame(run, {channels}, model, group));
            pointReader = prepareRecordedKeypoints(channels, group);
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : String(failure));
            return;
        }
        let raf = 0;
        let emittedTime = NaN;
        let ready = false;
        const warnedLayers = new Set<string>();
        const sample = <T,>(layer: string, time: number, read: () => T, empty: T): T => {
            try {return read();} catch (failure) {
                if (!warnedLayers.has(layer)) {
                    warnedLayers.add(layer);
                    console.warn('Skipping invalid recording sample; playback will continue', {layer, time, failure});
                }
                return empty;
            }
        };
        const tick = (): void => {
            const time = mediaAvailable ? getRecordingTime() : dataTimeRef.current;
            if (time === null) {
                if (!Number.isNaN(emittedTime)) {
                    state.current.frames = []; state.current.points = null;
                    emittedTime = NaN;
                    frameSubscribers.current.forEach(callback => callback([]));
                    pointSubscribers.current.forEach(callback => callback({pointNames: [], interleaved: new Float32Array()}));
                }
            } else if (time !== emittedTime) {
                    state.current.frames = modelReaders.flatMap((read, index) => sample(`model:${run.models[index].model_id}`, time,
                        () => [read(time)], []));
                    const points = sample('original keypoints', time, () => pointReader(time), null);
                    state.current.points = points ? {pointNames: points.names, interleaved: points.data} : null;
                    frameSubscribers.current.forEach(callback => callback(state.current.frames));
                    pointSubscribers.current.forEach(callback => callback(state.current.points ?? {pointNames: [], interleaved: new Float32Array()}));
                    emittedTime = time;
                    if (!ready && !error) {ready = true; onDataReady?.(manifest, true);}
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [run, manifest, loaded, group, getRecordingTime, clock, mediaAvailable, error, onDataReady]);

    useEffect(() => {
        if (!clock || mediaAvailable) return;
        const start = clock.timestamps_s[0];
        if (start === undefined) return;
        dataTimeRef.current = start; setDataTime(start); setDataPlaying(false);
    }, [clock, mediaAvailable]);

    useEffect(() => {
        if (!dataPlaying || mediaAvailable || !clock) return;
        const end = clock.timestamps_s[clock.timestamps_s.length - 1];
        let previous = performance.now();
        let raf = 0;
        const advance = (now: number): void => {
            dataTimeRef.current = Math.min(end, dataTimeRef.current + (now - previous) / 1000);
            previous = now;
            setDataTime(dataTimeRef.current);
            if (dataTimeRef.current >= end) { setDataPlaying(false); return; }
            raf = requestAnimationFrame(advance);
        };
        raf = requestAnimationFrame(advance);
        return () => cancelAnimationFrame(raf);
    }, [dataPlaying, mediaAvailable, clock]);

    const source = useMemo<KeypointsSource>(() => ({
        isLive: false,
        getModels: () => state.current.models,
        getLatestModelFrames: () => state.current.frames,
        getLatestKeypoints: () => state.current.points,
        subscribeToModels: callback => { modelSubscribers.current.add(callback); callback(state.current.models); return () => { modelSubscribers.current.delete(callback); }; },
        subscribeToModelFrames: callback => { frameSubscribers.current.add(callback); callback(state.current.frames); return () => { frameSubscribers.current.delete(callback); }; },
        subscribeToKeypoints: callback => { pointSubscribers.current.add(callback); if (state.current.points) callback(state.current.points); return () => { pointSubscribers.current.delete(callback); }; },
    }), []);

    const units = Object.values(run?.channels.find(item => item.sensor_group === group && item.kind === RecordingChannelKind.Landmarks)?.components ?? {})[0] ?? null;
    const runIds = useMemo(() => manifest?.runs.map(item => item.run_id) ?? [], [manifest]);
    const selection = useMemo<RecordingSelection>(() => ({
        cameras: run?.camera_geometry?.[group] ?? [],
        runIds,
        runId,
        selectRun: (nextRunId: number) => {
            const selected = manifest?.runs.find(item => item.run_id === nextRunId);
            if (!selected) throw new Error(`Recording result ${nextRunId} is not in the manifest`);
            setRunId(nextRunId); setGroup(selected.channels[0]?.sensor_group ?? '');
        },
        groups,
        group,
        selectGroup: setGroup,
        units,
        reload: reloadManifest,
    }), [runIds, runId, manifest, groups, group, units, reloadManifest, run]);

    const status = <>
        {!mediaAvailable && clock && <div className="flex items-center gap-2 p-1">
            <ButtonSm buttonType="secondary" text={dataPlaying ? 'Pause' : 'Play data'} disabled={loaded?.manifest !== manifest || !!error} onClick={() => setDataPlaying(value => !value)} />
            <input aria-label="Recording time" type="range" min={clock.timestamps_s[0]} max={clock.timestamps_s[clock.timestamps_s.length - 1]}
                step="any" value={dataTime} onChange={event => {dataTimeRef.current = Number(event.target.value); setDataTime(dataTimeRef.current);}} />
            <span>{dataTime.toFixed(3)} s</span>
        </div>}
        {manifest && loaded?.manifest !== manifest && !error && <p role="status" className="p-2">Loading recording data…</p>}
        {error && <p role="alert" className="text-error p-2">{error}</p>}
        {!manifest && !error && <p className="p-2">No reconstruction loaded.</p>}
    </>;
    return <KeypointsSourceProvider source={source}><RecordingSelectionContext.Provider value={selection}>
        <StatusContext.Provider value={status}>{children}</StatusContext.Provider>
    </RecordingSelectionContext.Provider></KeypointsSourceProvider>;
}
