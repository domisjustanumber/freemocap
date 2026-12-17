import React, {useEffect, useMemo, useRef, useState} from 'react';
import {PipelineNetworkTimeline} from '@/components/pipeline-metrics/PipelineNetworkTimeline';
import {buildTimelineViewModel, TIMELINE_MIN_BAR_MS} from '@/components/pipeline-metrics/pipelineTimelineModel';
import {captureLabel, JPEG_PASSTHROUGH, stageLabel, timingEngine} from '@/components/pipeline-metrics/pipelineTaskTopology';
import {type CameraToScreen, cameraToScreen, metricsState, type MetricsState, requestedRunKey, runLabel, sortStages} from '@/components/pipeline-metrics/pipelineMetricsState';
import {watchTileTimings} from '@/services/server/server-helpers/tile-timings-channel';
import type {DelayStats} from '@/services/server/transport/message-contract';
import type {TileTimingSummary} from '@skellycam/player';
import {feedPipelineTimingStore, PipelineTimingStore} from '@/services/server/server-helpers/pipeline-timing-store';
import {PIPELINE_TIMELINE_FRAME_WINDOW, type RunTimingSnapshot} from '@/services/server/server-helpers/pipeline-timing-types';
import {ConnectionState} from '@/services/server/server-helpers/websocket-connection';
import {TransportService} from '@/services/server/transport/TransportService';
import {DEFAULT_HOST, DEFAULT_PORT, serverUrls} from '@/constants/server-urls';
import {loadFromStorage, STORAGE_KEYS} from '@/components/control-panels/server-connection/storage';
import {IconButton, Callout} from '@skellycam/style';
import {TabbedContent} from '@/components/ui-components/TabbedContent';
import SettingSelectInput from '@/components/common/settings-layout/setting-select-input';
import {modelsOfRun, runAwaitingModels, stageEngine, SystemInformationPanel} from '@/components/pipeline-metrics/SystemInformationPanel';
import {requestSystemInformation, type SystemInformation, type SystemInformationState, watchSystemInformation} from '@/services/server/system-information';
import '@/components/pipeline-metrics/pipeline-metrics.css';

const POLL_MS = 250;
// A run's models load after it starts; the window asks again this often, for about a minute per run.
const MODELS_RETRY_MS = 2000, MODELS_RETRIES = 30;

const STATE_TEXT: Record<Exclude<MetricsState, 'ready' | 'timing-disabled'>, string> = {
    'disconnected': 'Not connected to the FreeMoCap server. This window reconnects on its own.',
    'no-pipeline': 'No pipeline is reporting timing. Start real-time processing or process a recording in the main window.',
    'not-running': 'This pipeline is not running.',
};

const TURN_ON = 'To turn it on: in the main window, click the sliders icon "Pipeline actions" next to the Real-time processing button and switch on "Log pipeline times" (it is off by default and saved).';

/** What the window says when the chosen run started with timing off, and exactly how to turn it on. */
export const TIMING_OFF_TEXT: Record<RunTimingSnapshot['mode'], string> = {
    realtime: `Pipeline timing is off for this real-time pipeline, so it sends no task events. ${TURN_ON} `
        + 'Then stop and start Real-time processing (click it twice): a running pipeline keeps the setting it started with.',
    posthoc: `Pipeline timing was off when this recording started processing, so it sends no task events. ${TURN_ON} `
        + 'The next recording you process is timed; a run keeps the setting it started with.',
};

export function StateNotice({state, run}: {state: Exclude<MetricsState, 'ready'>; run: RunTimingSnapshot | null}): React.ReactElement {
    return <Callout tone={state === 'timing-disabled' ? 'warning' : 'info'} className="pipeline-metrics-notice">
        {state === 'timing-disabled' ? TIMING_OFF_TEXT[run?.mode ?? 'realtime'] : STATE_TEXT[state]}
    </Callout>;
}

/** The tooltip of the timing lines that read like frame loss. */
const TIMING_ONLY = 'This is about the timing display only. No camera frame is dropped. The dropped-frame count is in the server log.';

const ms = (value: number) => value.toFixed(value >= 100 ? 0 : 1);
// Most capture steps take well under 0.1 ms, so they keep the 3 decimals that skellycam gives.
const captureMs = (value: number | null) => value == null ? '–' : value >= 1 ? ms(value) : value.toFixed(3);

// Measured on skellytracker 0a50c719 (pipeline-metrics-port-plan.md, PM state): CPU within noise, cuda 0.0 %, trt-rtx +0.08 ms.
const SPAN_COST = 'Its spans cost under 0.1 ms per frame (within noise on CPU).';

// The main window saves its server address in storage this window shares.
function applySavedServer(): void {
    serverUrls.setHost(loadFromStorage(STORAGE_KEYS.SERVER_HOST, DEFAULT_HOST));
    serverUrls.setPort(loadFromStorage(STORAGE_KEYS.SERVER_PORT, DEFAULT_PORT));
}

export default function PipelineMetricsWindowPage(): React.ReactElement {
    const [store] = useState(() => new PipelineTimingStore());
    const [connected, setConnected] = useState(false);
    const [runs, setRuns] = useState<RunTimingSnapshot[]>([]);
    const [selectedKey, setSelectedKey] = useState<string | null>(() => requestedRunKey(window.location.hash));
    const [frozen, setFrozen] = useState<RunTimingSnapshot | null>(null);
    const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
    const [systemInformation, setSystemInformation] = useState<SystemInformationState>({info: null, loading: false, error: null});
    const refreshSystemInformation = useRef<() => void>(() => {});
    // The decode and draw timings of the main window's camera tiles; null while no main window shares them.
    const [liveTiles, setTiles] = useState<TileTimingSummary[] | null>(null);
    const [frozenTiles, setFrozenTiles] = useState<TileTimingSummary[] | null>(null);
    useEffect(() => watchTileTimings(setTiles), []);

    // The page's own title would otherwise name the window "FreeMoCap".
    useEffect(() => { document.title = 'FreeMoCap pipeline metrics'; }, []);

    // An opener that names a run (a posthoc card's "Open metrics") switches an open window to it.
    useEffect(() => {
        const onHash = () => {
            const key = requestedRunKey(window.location.hash);
            if (key) { setSelectedKey(key); setFrozen(null); }
        };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);

    // One more transport client, like the main window: it reconnects by itself and asks for timing on every connect.
    useEffect(() => {
        applySavedServer();
        // It draws no camera images, so it declines frames: the server then skips their JPEG, compose and encode work.
        const transport = new TransportService({url: serverUrls.getWebSocketUrl(), frames: false});
        const onState = (state: ConnectionState) => setConnected(state === ConnectionState.CONNECTED);
        transport.on('state-change', onState);
        const stopFeed = feedPipelineTimingStore(transport, store);
        // The static groups: fetched on every connect (a restarted or another server answers for itself) and on refresh.
        const systemWatch = watchSystemInformation(transport, signal => requestSystemInformation(serverUrls.getHttpUrl(), signal), setSystemInformation);
        refreshSystemInformation.current = systemWatch.refresh;
        const onStorage = (event: StorageEvent) => {
            if (event.key !== STORAGE_KEYS.SERVER_HOST && event.key !== STORAGE_KEYS.SERVER_PORT) return;
            applySavedServer();
            transport.updateUrl(serverUrls.getWebSocketUrl());
            transport.disconnect();
            transport.connect();
        };
        window.addEventListener('storage', onStorage);
        transport.connect();
        const poll = setInterval(() => setRuns(store.runs()), POLL_MS);
        return () => {
            clearInterval(poll);
            window.removeEventListener('storage', onStorage);
            stopFeed();
            systemWatch.stop();
            transport.off('state-change', onState);
            transport.disconnect();
        };
    }, [store]);

    const live = runs.find(run => run.key === selectedKey) ?? runs[0] ?? null;
    const run = frozen ?? live;
    const tiles = frozen ? frozenTiles : liveTiles;
    const state = metricsState(connected, run);
    const awaitingModels = runAwaitingModels(systemInformation, run);
    const modelRetries = useRef(new Map<string, number>());
    useEffect(() => {
        const attempts = awaitingModels ? modelRetries.current.get(awaitingModels) ?? 0 : MODELS_RETRIES;
        if (!awaitingModels || attempts >= MODELS_RETRIES) return;
        const timer = setTimeout(() => {
            modelRetries.current.set(awaitingModels, attempts + 1);
            refreshSystemInformation.current();
        }, MODELS_RETRY_MS);
        return () => clearTimeout(timer);
    }, [awaitingModels, systemInformation]);
    const model = useMemo(() => buildTimelineViewModel({
        events: run?.events ?? [], configuredCameraFpsHz: run?.configuredCameraFpsHz ?? null, incompleteFrames: run?.incompleteFrames,
    }), [run]);

    return (
        <div className="pipeline-metrics-page">
            <div className="pipeline-metrics-header flex flex-row items-center gap-2 flex-wrap">
                <span className="title">Pipeline metrics</span>
                <span className={`text md ${connected ? 'text-success' : 'text-gray'}`}>
                    {connected ? 'Connected' : 'Not connected'}
                </span>
                <div className="flex-1"/>
                {runs.length > 0 && <SettingSelectInput label="Pipeline run" value={live?.key ?? ''} disabled={frozen != null}
                    options={runs.map(option => ({label: runLabel(option), value: option.key}))} onChange={setSelectedKey}/>}
                {/* Electron's window-open handler captures the window (pipeline-metrics-window.ts); a browser has no such handler. */}
                {navigator.userAgent.includes('Electron') && <IconButton icon="camera-icon" title="Save snapshot" ariaLabel="Save snapshot"
                    onClick={() => window.open('freemocap-snapshot:pipeline-metrics')}/>}
                <IconButton icon={frozen ? 'play-icon' : 'pause-icon'} title={frozen ? 'Resume' : 'Pause'}
                    onClick={() => { setFrozen(frozen ? null : live); setFrozenTiles(liveTiles); }}/>
            </div>

            {/* The part above the tabs stays put; it shrinks and scrolls when the window is short, so the tabs keep their height. */}
            <div className="pipeline-metrics-top">
                {/* Host, GPUs, runtime, execution providers, models of the selected run and live load (pipeline-metrics-port-plan.md §5). */}
                <SystemInformationPanel state={systemInformation} run={run} connected={connected}
                    liveLoad={runs.find(entry => entry.liveLoad)?.liveLoad ?? null} onRefresh={() => refreshSystemInformation.current()}/>

                {state !== 'ready' || !run
                    ? <StateNotice state={state as Exclude<MetricsState, 'ready'>} run={run}/>
                    : <RunSummary run={run} tiles={tiles}/>}
            </div>

            {state === 'ready' && run && (
                <div className="pipeline-metrics-tabs">
                    <RunTabs run={run} info={systemInformation.info} model={model} selectedTaskId={selectedTaskId} onSelectTask={setSelectedTaskId} tiles={tiles}/>
                </div>
            )}
        </div>
    );
}

export function RunSummary({run, tiles = null}: {run: RunTimingSnapshot; tiles?: readonly TileTimingSummary[] | null}): React.ReactElement {
    const lag = Object.entries(run.nodeLag);
    return (
        <div className="pipeline-metrics-summary flex flex-col gap-1">
            <p className="text sm pipeline-metrics-warning-text">
                {run.mode === 'realtime'
                    ? `Timing is on for this pipeline (log_pipeline_times). ${SPAN_COST}`
                    : `Timing is on for the whole posthoc run. ${SPAN_COST}`}
            </p>
            <p className="text md">
                {run.endToEnd
                    ? <>End-to-end per complete frame: <strong>{ms(run.endToEnd.meanMs)} ms</strong> mean
                        (range {ms(run.endToEnd.minMs)}–{ms(run.endToEnd.maxMs)} ms, {run.endToEnd.frames} frames)</>
                    : 'Waiting for a complete frame…'}
            </p>
            <p className="text sm pipeline-metrics-help">
                From each frame's own events: its first event start to its last event end. Frames are sampled about four times a second.
            </p>
            {run.mode === 'realtime' && <CameraToScreenSummary model={cameraToScreen(run, tiles)}/>}
            <p className="text sm text-gray">
                {run.mode === 'realtime'
                    ? `Dropped timing events: ${run.droppedInLastMessage} in the newest message, ${run.droppedSinceOpened} since this window opened.`
                    : 'Dropped timing events are not counted for a posthoc run: its buffer drops its oldest records silently while nothing reads them.'}
                {run.incompleteFrames.length > 0 && <span title={TIMING_ONLY} className="pipeline-metrics-warning-text"> · timing of {run.incompleteFrames.length} frame(s) still arriving</span>}
                {/* Lag and stall follow the camera rate; a posthoc run reads its videos as fast as it tracks. */}
                {run.mode === 'realtime' && lag.map(([kind, frames]) => <span key={kind} title={TIMING_ONLY} className={frames <= 3 ? 'pipeline-metrics-warning-text' : 'text-error'}> · {kind} timing reports {frames} frame(s) behind</span>)}
                {run.mode === 'realtime' && run.staleNodes.length > 0 && <span className="text-error"> · stalled: {run.staleNodes.join(', ')}</span>}
            </p>
        </div>
    );
}

/** The tabs under the summary: the timeline of the slower tasks first, then the full list of stages. */
export function RunTabs({run, info, model, selectedTaskId, onSelectTask, tiles = null}: {
    run: RunTimingSnapshot; info: SystemInformation | null; model: ReturnType<typeof buildTimelineViewModel>;
    selectedTaskId: string | null; onSelectTask: (taskId: string | null) => void; tiles?: readonly TileTimingSummary[] | null;
}): React.ReactElement {
    return <TabbedContent tabs={[
        {label: 'Timeline', content: <div className="pipeline-metrics-tab-column">
            <p className="text sm pipeline-metrics-help pipeline-metrics-tab-intro">
                The timeline shows the newest {PIPELINE_TIMELINE_FRAME_WINDOW} frames and hides bars shorter than {TIMELINE_MIN_BAR_MS} ms.
                All stages lists every stage.
            </p>
            <div className="pipeline-metrics-timeline-frame">
                <PipelineNetworkTimeline model={model} selectedTaskId={selectedTaskId} onSelectTask={onSelectTask}/>
            </div>
        </div>},
        {label: 'All stages', content: <div className="pipeline-metrics-scroll"><StageTable run={run} info={info} tiles={tiles}/></div>},
    ]}/>;
}

const stats = (entry: DelayStats) => `p50 ${captureMs(entry.p50_ms)} ms, p95 ${captureMs(entry.p95_ms)} ms`;

/** Camera to screen: the two measured parts, their sum as an approximation, and the disk write apart from them. */
export function CameraToScreenSummary({model}: {model: CameraToScreen}): React.ReactElement {
    const {pages, pageToScreen, totalMs, diskWrite} = model;
    return (
        <div className="flex flex-col gap-1">
            <p className="text md">
                {totalMs != null
                    ? <>Camera to screen, about <strong>{ms(totalMs)} ms</strong>: the sum of two medians on two clocks, not a measured value.</>
                    : pages.length > 1 ? 'More than one page gets frames, so there is no total.'
                        : 'Camera to screen: no total, because one of its two parts has no value.'}
            </p>
            <p className="text sm">
                {pages.length === 0 ? 'Camera to page: no acknowledged frame in the last second.'
                    : pages.map(([page, entry]) => `Camera to page: ${stats(entry)} (${entry.n} frames${pages.length > 1 ? `, page ${page}` : ''}).`).join(' ')}
                {' '}From the camera arrival of a frame to the server's receipt of the page's acknowledgment of it, on the server clock.
                It includes the tracking, the send of the frame and the short way back of the acknowledgment.
            </p>
            <p className="text sm">
                {pageToScreen ? `Page to screen: ${stats(pageToScreen.stats)} (${pageToScreen.cameraId}, the slowest camera tile). `
                    + 'From the frame loop of the main window taking the frame to the end of its draw, on the page clock.'
                    : model.tilesShared ? 'Page to screen: no draw in the last second (the display is paused, or no camera tile is open).'
                        : 'Page to screen: no data from the main window.'}
            </p>
            {diskWrite.length > 0 && <p className="text sm">
                Write video to disk: {diskWrite.map(([cameraId, entry]) => `${cameraId} ${entry.p50_ms == null ? '–' : `${captureMs(entry.p50_ms)} ms`}`).join(', ')}.
                {' '}It runs at the same time, so it is not in the total.
            </p>}
        </div>
    );
}

/** One row of a skellycam step or delay, or of a tile step or delay: its p50 as ms/frame, its p95 and max as range. */
function CaptureRow({id, label, engine, entry, perFrame}: {id: string; label: string; engine: string; entry: DelayStats; perFrame: boolean}): React.ReactElement {
    return (
        <tr>
            <td title={id}>{label}</td>
            <td>{engine}</td>
            <td className="num text-nowrap">{captureMs(entry.p50_ms)}</td>
            <td className="num text-nowrap">{perFrame && entry.p50_ms ? (1000 / entry.p50_ms).toFixed(1) : '–'}</td>
            <td className="num text-nowrap">p95 {captureMs(entry.p95_ms)}, max {captureMs(entry.max_ms)}</td>
            <td className="num text-nowrap">{entry.n}</td>
        </tr>
    );
}

/** Each stage, each capture step and delay of the run, and each step and delay of the main window's camera tiles, as one table. */
export function StageTable({run, info, tiles = null}: {run: RunTimingSnapshot; info: SystemInformation | null; tiles?: readonly TileTimingSummary[] | null}): React.ReactElement {
    const models = (info && modelsOfRun(info, run)?.models) ?? [];
    // A tile of a camera that left keeps a summary with no sample: no row. The live preview has no part in a posthoc run.
    const drawingTiles = (run.mode === 'realtime' ? tiles ?? [] : []).filter(tile => tile.camera_id && [...Object.values(tile.steps), ...Object.values(tile.delays)].some(entry => entry.n > 0));
    return (
        <div className="flex flex-col gap-1">
            {(run.stages.length > 0 || Object.keys(run.captureSteps).length > 0 || drawingTiles.length > 0) && <table className="data-table compact pipeline-metrics-stage-table">
                <thead>
                    <tr>
                        <th>Stage</th><th>Engine</th><th className="num text-nowrap">ms/frame</th><th className="num text-nowrap">FPS</th>
                        <th className="num text-nowrap">range (ms)</th><th className="num text-nowrap">frames</th>
                    </tr>
                </thead>
                <tbody>
                    {sortStages(run.stages).map(stage => (
                        <tr key={stage.sourceKey}>
                            <td>{stageLabel(stage.sourceKey, stage.stage, stage.cameraId)}</td>
                            <td>{timingEngine(stage) === 'legacy' ? 'legacy' /* Deleted at skellytracker stage 2.4 (legacy tracker benchmark). */ : stageEngine(stage.stage, models)}</td>
                            <td className="num text-nowrap">{ms(stage.meanMs)}</td>
                            <td className="num text-nowrap">{stage.fps.toFixed(1)}</td>
                            <td className="num text-nowrap">{ms(stage.minMs)}–{ms(stage.maxMs)}</td>
                            <td className="num text-nowrap">{stage.frames}</td>
                        </tr>
                    ))}
                    {/* One row for each camera and each step and delay that skellycam sends. */}
                    {Object.entries(run.captureSteps).flatMap(([cameraId, steps]) => [
                        ...Object.entries(steps).map(([step, entry]) => <CaptureRow key={`capture:${cameraId}:${step}`} id={step}
                            label={captureLabel(cameraId, step)} engine="skellycam" entry={entry} perFrame={entry.cadence === 'frame'}/>),
                        ...Object.entries(run.captureDelays[cameraId] ?? {}).map(([delay, entry]) => <CaptureRow key={`delay:${cameraId}:${delay}`} id={delay}
                            label={captureLabel(cameraId, delay)} engine="skellycam" entry={entry} perFrame={false}/>),
                        // skellycam sends no jpeg_encode step for a camera that sends JPEG (capture-timings.md 8.4).
                        ...(Object.keys(steps).length > 0 && !steps.jpeg_encode ? [<tr key={`capture:${cameraId}:jpeg_encode`}>
                            <td title="jpeg_encode">{captureLabel(cameraId, 'jpeg_encode')}</td><td>skellycam</td><td colSpan={4}>{JPEG_PASSTHROUGH}</td>
                        </tr>] : []),
                    ])}
                    {drawingTiles.flatMap(tile => [
                        ...Object.entries(tile.steps).map(([step, entry]) => <CaptureRow key={`tile:${tile.camera_id}:${step}`} id={step}
                            label={captureLabel(tile.camera_id!, step)} engine="UI tile" entry={entry} perFrame={entry.cadence === 'frame'}/>),
                        ...Object.entries(tile.delays).map(([delay, entry]) => <CaptureRow key={`tile:${tile.camera_id}:${delay}`} id={delay}
                            label={captureLabel(tile.camera_id!, delay)} engine="UI tile" entry={entry} perFrame={false}/>),
                    ])}
                </tbody>
            </table>}
            <p className="text sm pipeline-metrics-help">
                FPS is 1000 ÷ the stage's mean ms/frame: the rate that stage alone would allow, not the pipeline's frame rate.
                Engine is the execution provider of a model's inference stage; "—" means that the server names none.
                A skellycam row is a capture step of one camera over its last second: ms/frame is its p50, range is its p95 and max,
                frames is its sample count, and FPS is shown only for a step that runs once per frame.
                A UI tile row is the same for a camera tile of the main window. A row marked "a delay" is the time between two points,
                not work: it is never added to a step.
            </p>
        </div>
    );
}
