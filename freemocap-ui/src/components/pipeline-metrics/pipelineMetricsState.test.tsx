// The layout and the timing words of the pipeline metrics window (ADR-WX6N):
// - From the top, these parts stay put: the header bar, the system information panel, and the summary lines of
//   `RunSummary` down to the "Dropped timing events" line. When the window is short, this part shrinks and scrolls.
// - Under it, a tab bar (`TabbedContent`, with the roles `tablist`, `tab` and `tabpanel` and `aria-selected`). Tab 1
//   "Timeline" is the default. It shows `PipelineNetworkTimeline`, which hides the bars under `TIMELINE_MIN_BAR_MS`,
//   and the sentence about that rule. Tab 2 "All stages" shows the table of each stage and each capture step
//   (`StageTable`) in a box that scrolls inside.
// - The tab content fills the rest of the window. It keeps a minimum height (`.pipeline-metrics-tabs` in pipeline-metrics.css, 240 px), so it
//   never has 0 height.
// - The timing lines say that they are about the timing display: "timing of N frame(s) still arriving" and
//   "<kind> timing reports <frames> frame(s) behind". Both have the tooltip "This is about the timing display only.
//   No camera frame is dropped. The dropped-frame count is in the server log." The colours do not change.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {encode} from 'cbor-x';
import {decodeMessage} from '@/services/server/transport/cbor-codec';
import type {PipelineTimingMessage} from '@/services/server/transport/message-contract';
import {PipelineTimingStore} from '@/services/server/server-helpers/pipeline-timing-store';
import type {SystemInformation} from '@/services/server/system-information';
import {MISSING} from './SystemInformationPanel';
import {CameraToScreenSummary, RunSummary, RunTabs, StageTable, StateNotice} from './PipelineMetricsWindowPage';
import {buildTimelineViewModel, TIMELINE_MIN_BAR_MS} from './pipelineTimelineModel';
import {cameraToScreen, requestedRunKey, runLabel} from './pipelineMetricsState';
import type {RunTimingSnapshot} from '@/services/server/server-helpers/pipeline-timing-types';

function run(overrides: Partial<RunTimingSnapshot> = {}): RunTimingSnapshot {
    return {key: 'realtime:p1', mode: 'realtime', pipelineId: 'p1', cameraGroupId: 'group1', recordingName: null,
        active: true, timingEnabled: true, configuredCameraFpsHz: 30, events: [], incompleteFrames: [],
        nodeLag: {aggregator: 2}, staleNodes: ['skeleton_inference'], droppedInLastMessage: 0, droppedSinceOpened: 0,
        endToEnd: null, stages: [], liveLoad: null, captureSteps: {}, captureDelays: {}, cameraToPage: {}, receivedAtMs: 0, ...overrides};
}

test('a posthoc run is labelled by its recording, else its pipeline id', () => {
    assert.equal(runLabel(run()), 'Real-time · camera group group1');
    assert.equal(runLabel(run({mode: 'posthoc', cameraGroupId: null, recordingName: 'session_1'})), 'Posthoc · session_1');
    assert.equal(runLabel(run({mode: 'posthoc', cameraGroupId: null})), 'Posthoc · p1');
});

test('lag and stall show for a realtime run and are hidden for a posthoc run', () => {
    const realtime = renderToStaticMarkup(<RunSummary run={run()}/>);
    assert.match(realtime, /aggregator timing reports 2 frame\(s\) behind/);
    assert.match(realtime, /stalled: skeleton_inference/);
    const posthoc = renderToStaticMarkup(<RunSummary run={run({mode: 'posthoc', key: 'posthoc:p1', cameraGroupId: null})}/>);
    assert.doesNotMatch(posthoc, /aggregator timing|stalled/);
    assert.match(posthoc, /whole posthoc run/);
});

test('the window reads the run to preselect from its hash', () => {
    assert.equal(requestedRunKey('#/pipeline-metrics?pipeline=posthoc%3Aabc-1'), 'posthoc:abc-1');
    assert.equal(requestedRunKey('#/pipeline-metrics'), null);
});

test('timing off says how to turn it on, and that real-time processing must restart', () => {
    const realtime = renderToStaticMarkup(<StateNotice state="timing-disabled" run={run({timingEnabled: false})}/>);
    assert.match(realtime, /off for this real-time pipeline/);
    assert.match(realtime, /sliders icon (&quot;|")Pipeline actions(&quot;|") next to the Real-time processing button/);
    assert.doesNotMatch(realtime, /gear/, 'the button shows sliders, not a gear');
    assert.match(realtime, /Log pipeline times/);
    assert.match(realtime, /stop and start Real-time processing/);
    const posthoc = renderToStaticMarkup(<StateNotice state="timing-disabled" run={run({mode: 'posthoc', timingEnabled: false})}/>);
    assert.match(posthoc, /off when this recording started processing/);
    assert.match(posthoc, /next recording you process is timed/);
});

test('a posthoc run says its dropped timing events are not counted', () => {
    const posthoc = renderToStaticMarkup(<RunSummary run={run({mode: 'posthoc', key: 'posthoc:p1', cameraGroupId: null, droppedSinceOpened: 0})}/>);
    assert.match(posthoc, /not counted for a posthoc run/);
    assert.doesNotMatch(posthoc, /since this window opened/);
    assert.match(renderToStaticMarkup(<RunSummary run={run()}/>), /since this window opened/);
});

test('each capture step that the server sends shows as one row; known ids have plain names, an unknown id shows as its id', () => {
    const step = (n: number, p50: number | null, cadence = 'frame') =>
        ({kind: 'work', cadence, where: 'camera_loop', n, p50_ms: p50, p95_ms: p50, max_ms: p50});
    // As the server encodes it; a step id that this UI does not know shows the same way.
    const wire = {kind: 'pipeline_timing', version: 0, timestamp: 0, sequence: 1, mode: 'realtime', pipeline_id: 'p1',
        camera_group_id: 'group1', realtime_pipeline_active: true, log_pipeline_times_enabled: true, per_node: {}, per_camera: {},
        events: [], clock_domain: 'perf_counter', relay_perf_counter_ns: 0, dropped_timing_events: 0, node_lag: {},
        incomplete_frames: [], stale_nodes: [],
        // cam0: the OpenCV source, which encodes each frame. cam1: native Windows capture, which passes the camera JPEG on.
        capture_steps: {cam0: {opencv_retrieve: step(30, 4.2), jpeg_encode: step(30, 0.512)},
            cam1: {camera_sample_copy: step(30, 0.041), mkv_mux: step(30, 0.012), new_skellycam_step: step(0, null, 'event')}},
        capture_delays: {cam0: {arrival_to_published: {where: 'camera_loop', n: 30, p50_ms: 2, p95_ms: 3, max_ms: 4}}}};
    const store = new PipelineTimingStore();
    store.ingest(decodeMessage(encode(wire)) as PipelineTimingMessage, 0);
    const html = renderToStaticMarkup(<StageTable run={store.runs(0)[0]} info={null}/>);
    const rows = [...html.matchAll(/<tr><td[^>]*>([^<]+)<\/td><td>skellycam<\/td>(.*?)<\/tr>/g)]
        .map(([, label, cells]) => [label, ...[...cells.matchAll(/>([^<]*)<\/td>/g)].map(([, cell]) => cell)]);
    assert.deepEqual(rows, [
        ['cam0 · Get frame from OpenCV (includes hidden JPEG decode, and on Windows the wait for the camera)', '4.2', '238.1', 'p95 4.2, max 4.2', '30'],
        ['cam0 · JPEG encode', '0.512', '1953.1', 'p95 0.512, max 0.512', '30'],
        // A delay is not a rate: no FPS.
        ['cam0 · Camera arrival to frame ring (a delay)', '2.0', '–', 'p95 3.0, max 4.0', '30'],
        ['cam1 · camera_sample_copy', '0.041', '24390.2', 'p95 0.041, max 0.041', '30'],
        ['cam1 · Write video to disk', '0.012', '83333.3', 'p95 0.012, max 0.012', '30'],
        ['cam1 · new_skellycam_step', '–', '–', 'p95 –, max –', '0'],
        // No jpeg_encode step: the step does not apply, because the camera sends JPEG (capture-timings.md 8.4).
        ['cam1 · JPEG encode', 'Not needed: the camera sends JPEG'],
    ]);
    assert.match(html, /<td title="opencv_retrieve">/, 'the skellycam id stays in the tooltip');
    // No capture summary (a posthoc run, or no camera): no capture row and no error.
    const posthoc = decodeMessage(encode({...wire, mode: 'posthoc', capture_steps: undefined, capture_delays: undefined})) as PipelineTimingMessage;
    assert.deepEqual([posthoc.capture_steps, posthoc.capture_delays, posthoc.camera_to_page], [{}, {}, {}]);
});

test('the delays of skellycam and the camera-to-page time of each page arrive in the run as the server sends them', () => {
    const delay = {where: 'camera_loop', n: 30, p50_ms: 2, p95_ms: 3, max_ms: 4};
    const page = {n: 28, p50_ms: 61.5, p95_ms: 70.25, max_ms: 80};
    const wire = {kind: 'pipeline_timing', version: 0, timestamp: 0, sequence: 1, mode: 'realtime', pipeline_id: 'p1',
        camera_group_id: 'group1', realtime_pipeline_active: true, log_pipeline_times_enabled: true, per_node: {}, per_camera: {},
        events: [], clock_domain: 'perf_counter', relay_perf_counter_ns: 0, dropped_timing_events: 0, node_lag: {},
        incomplete_frames: [], stale_nodes: [], capture_steps: {},
        capture_delays: {cam0: {arrival_to_published: delay}}, camera_to_page: {'page-1': page}};
    const store = new PipelineTimingStore();
    store.ingest(decodeMessage(encode(wire)) as PipelineTimingMessage, 0);
    const [snapshot] = store.runs(0);
    assert.deepEqual(snapshot.captureDelays, {cam0: {arrival_to_published: delay}});
    assert.deepEqual(snapshot.cameraToPage, {'page-1': page});
});

test('the timing lines say they are about the timing display, with a tooltip', () => {
    const tooltip = 'This is about the timing display only. No camera frame is dropped. The dropped-frame count is in the server log.';
    const html = renderToStaticMarkup(<RunSummary run={run({incompleteFrames: [7, 8],
        nodeLag: {aggregator: 2, skeleton_inference: 5}})}/>);
    assert.match(html, new RegExp(`<span title="${tooltip}" class="pipeline-metrics-warning-text"> · timing of 2 frame\\(s\\) still arriving</span>`));
    assert.match(html, new RegExp(`<span title="${tooltip}" class="pipeline-metrics-warning-text"> · aggregator timing reports 2 frame\\(s\\) behind</span>`));
    assert.match(html, new RegExp(`<span title="${tooltip}" class="text-error"> · skeleton_inference timing reports 5 frame\\(s\\) behind</span>`));
    assert.doesNotMatch(html, /incomplete frame|\+2/);
});

test('the Engine column shows the execution provider that the server gives for an inference stage, else a dash', () => {
    const stage = (name: string) => ({sourceKey: `skeleton_inference:${name}`, stage: name, nodeKind: 'skeleton_inference', cameraId: null,
        meanMs: 2, minMs: 1, maxMs: 3, fps: 500, frames: 9});
    const timed = run({stages: ['frame_read', 'person.preprocess', 'person.inference', 'body.inference'].map(stage)});
    const info = {runs: [{mode: 'realtime', pipeline_id: 'p1', requested_provider: null,
        models: [{node: 'person', key: 'yolox', execution_provider: 'ep-name-from-the-server'}]}]} as unknown as SystemInformation;
    const engines = (shownInfo: SystemInformation | null) => Object.fromEntries(
        [...renderToStaticMarkup(<StageTable run={timed} info={shownInfo}/>).matchAll(/<tr><td>([^<]+)<\/td><td>([^<]*)<\/td>/g)].map(([, label, engine]) => [label, engine]));
    assert.deepEqual(engines(info), {'Frame read': MISSING, 'person.preprocess': MISSING, 'person.inference': 'ep-name-from-the-server', 'body.inference': MISSING});
    assert.deepEqual(new Set(Object.values(engines(null))), new Set([MISSING]));
});

test('the summary ends at the dropped timing events; the stage table is only in the All stages tab', () => {
    const ready = run({stages: [{sourceKey: 'node:aggregator', stage: 'aggregator', nodeKind: 'aggregator', cameraId: null, meanMs: 2, minMs: 1,
        maxMs: 3, fps: 500, frames: 9}]});
    const summary = renderToStaticMarkup(<RunSummary run={ready}/>);
    assert.doesNotMatch(summary, /<table|FPS is 1000/);
    const model = buildTimelineViewModel({events: [], configuredCameraFpsHz: 30});
    const tabs = renderToStaticMarkup(<RunTabs run={ready} info={null} model={model} selectedTaskId={null} onSelectTask={() => {}}/>);
    // The tab bar: Timeline first and selected, All stages second.
    assert.match(tabs, /<div class="main-tab-bar" role="tablist">/);
    const tabRoles = [...tabs.matchAll(/<button type="button" role="tab"[^>]* aria-selected="(true|false)"[^>]*><p[^>]*>([^<]+)<\/p>/g)]
        .map(([, selected, label]) => [label, selected]);
    assert.deepEqual(tabRoles, [['Timeline', 'true'], ['All stages', 'false']]);
    const panels = tabs.split('role="tabpanel"').slice(1);
    assert.equal(panels.length, 2);
    assert.match(panels[0], /^[^>]*style="display:block"/);
    assert.match(panels[0], new RegExp(`hides bars shorter than ${TIMELINE_MIN_BAR_MS} ms`));
    assert.doesNotMatch(panels[0], /<table/);
    assert.match(panels[1], /^[^>]*style="display:none"/);
    assert.match(panels[1], /<div class="pipeline-metrics-scroll"><div class="flex flex-col gap-1"><table/);
    assert.match(panels[1], /FPS is 1000/);
});


const tileSummary = (cameraId: string, draws: number, drawMs: number | null, receiveToDrawMs: number | null) => ({
    source: 'ui', camera_group_id: null, camera_id: cameraId, clock: 'performance.now', seq: 0, window_end_ns: 0, window_s: 1,
    steps: {ui_jpeg_decode: {kind: 'work' as const, cadence: 'frame' as const, where: 'ui_tile', n: draws, p50_ms: drawMs, p95_ms: drawMs, max_ms: drawMs},
        ui_draw: {kind: 'work' as const, cadence: 'frame' as const, where: 'ui_tile', n: draws, p50_ms: drawMs, p95_ms: drawMs, max_ms: drawMs}},
    delays: {receive_to_draw: {where: 'ui_tile', n: draws, p50_ms: receiveToDrawMs, p95_ms: receiveToDrawMs, max_ms: receiveToDrawMs}},
});

test('the preview decode and draw of each camera tile of the main window show as rows of the UI tile', () => {
    const html = renderToStaticMarkup(<StageTable run={run()} info={null}
        tiles={[tileSummary('cam0', 30, 2.5, 9.25), tileSummary('gone', 0, null, null)]}/>);
    const rows = [...html.matchAll(/<tr><td[^>]*>([^<]+)<\/td><td>UI tile<\/td>(.*?)<\/tr>/g)]
        .map(([, label, cells]) => [label, ...[...cells.matchAll(/>([^<]*)<\/td>/g)].map(([, cell]) => cell)]);
    assert.deepEqual(rows, [
        ['cam0 · Preview JPEG decode in the main window', '2.5', '400.0', 'p95 2.5, max 2.5', '30'],
        ['cam0 · Preview draw in the main window', '2.5', '400.0', 'p95 2.5, max 2.5', '30'],
        ['cam0 · Page to screen (a delay)', '9.3', '–', 'p95 9.3, max 9.3', '30'],
    ], 'a tile with no sample (its camera left) gives no row');
    // The live preview has no part in a posthoc run: no tile row there.
    const posthoc = renderToStaticMarkup(<StageTable run={run({mode: 'posthoc', key: 'posthoc:p1', cameraGroupId: null})} info={null}
        tiles={[tileSummary('cam0', 30, 2.5, 9.25)]}/>);
    assert.doesNotMatch(posthoc, /<td>UI tile<\/td>/);
});

test('the number cells of the stage table do not wrap; the label may wrap', () => {
    const html = renderToStaticMarkup(<StageTable run={run({captureSteps: {cam0: {opencv_retrieve:
        {kind: 'work', cadence: 'frame', where: 'camera_loop', n: 30, p50_ms: 31.8, p95_ms: 33, max_ms: 35.2}}}})} info={null}/>);
    const cells = [...html.matchAll(/<td class="([^"]*)">/g)].map(([, classes]) => classes);
    assert.ok(cells.length === 4 && cells.every(classes => classes.split(' ').includes('text-nowrap')), cells.join(' | '));
    assert.match(html, /<td title="opencv_retrieve">cam0 · Get frame from OpenCV/);
});

test('camera to screen is the sum of two medians on two clocks, and the disk write is apart', () => {
    const page = {n: 28, p50_ms: 61.5, p95_ms: 70, max_ms: 80};
    const disk = {kind: 'work', cadence: 'frame', where: 'recorder_thread', n: 30, p50_ms: 0.012, p95_ms: 0.09, max_ms: 3.7};
    const live = run({cameraToPage: {'page-1': page}, captureSteps: {cam0: {mkv_mux: disk}, cam1: {mkv_mux: {...disk, n: 0, p50_ms: null}}}});
    const model = cameraToScreen(live, [tileSummary('cam0', 30, 2, 9), tileSummary('cam1', 30, 2, 14)]);
    // The slowest camera tile: the frame is on the screen when its last tile drew it.
    assert.deepEqual(model.pageToScreen, {cameraId: 'cam1', stats: {where: 'ui_tile', n: 30, p50_ms: 14, p95_ms: 14, max_ms: 14}});
    assert.equal(model.totalMs, 75.5);
    const html = renderToStaticMarkup(<CameraToScreenSummary model={model}/>);
    assert.match(html, /Camera to screen, about <strong>75\.5 ms<\/strong>: the sum of two medians on two clocks, not a measured value/);
    assert.match(html, /Camera to page: p50 61\.5 ms, p95 70\.0 ms/);
    assert.match(html, /includes the tracking/);
    assert.match(html, /Page to screen: p50 14\.0 ms, p95 14\.0 ms \(cam1, the slowest camera tile\)/);
    assert.match(html, /Write video to disk: cam0 0\.012 ms, cam1 –\. It runs at the same time, so it is not in the total\./);
    assert.doesNotMatch(html, /p95[^.]*Camera to screen/);

    // The display pause of the main window: it acknowledges frames, but draws none. No total.
    const paused = cameraToScreen(live, [tileSummary('cam0', 0, null, null)]);
    assert.equal(paused.totalMs, null);
    assert.match(renderToStaticMarkup(<CameraToScreenSummary model={paused}/>), /Page to screen: no draw in the last second \(the display is paused, or no camera tile is open\)/);
    // No main window shares its tiles: no page-to-screen value and no total.
    assert.equal(cameraToScreen(live, null).totalMs, null);
    assert.match(renderToStaticMarkup(<CameraToScreenSummary model={cameraToScreen(live, null)}/>), /Page to screen: no data from the main window/);
    // Two pages get frames: the tiles belong to one of them, so there is no total.
    const two = cameraToScreen(run({cameraToPage: {'page-1': page, 'page-2': page}}), [tileSummary('cam0', 30, 2, 9)]);
    assert.equal(two.totalMs, null);
    assert.match(renderToStaticMarkup(<CameraToScreenSummary model={two}/>), /More than one page gets frames, so there is no total/);
});
