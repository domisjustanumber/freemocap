import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {encode} from 'cbor-x';
import {decodeMessage} from '@/services/server/transport/cbor-codec';
import type {PipelineTimingMessage} from '@/services/server/transport/message-contract';
import {PipelineTimingStore} from '@/services/server/server-helpers/pipeline-timing-store';
import {RunSummary, StateNotice} from './PipelineMetricsWindowPage';
import {requestedRunKey, runLabel} from './pipelineMetricsState';
import type {RunTimingSnapshot} from '@/services/server/server-helpers/pipeline-timing-types';

function run(overrides: Partial<RunTimingSnapshot> = {}): RunTimingSnapshot {
    return {key: 'realtime:p1', mode: 'realtime', pipelineId: 'p1', cameraGroupId: 'group1', recordingName: null,
        active: true, timingEnabled: true, configuredCameraFpsHz: 30, events: [], incompleteFrames: [],
        nodeLag: {aggregator: 2}, staleNodes: ['skeleton_inference'], droppedInLastMessage: 0, droppedSinceOpened: 0,
        endToEnd: null, stages: [], liveLoad: null, captureSteps: {}, receivedAtMs: 0, ...overrides};
}

test('a posthoc run is labelled by its recording, else its pipeline id', () => {
    assert.equal(runLabel(run()), 'Real-time · camera group group1');
    assert.equal(runLabel(run({mode: 'posthoc', cameraGroupId: null, recordingName: 'session_1'})), 'Posthoc · session_1');
    assert.equal(runLabel(run({mode: 'posthoc', cameraGroupId: null})), 'Posthoc · p1');
});

test('lag and stall show for a realtime run and are hidden for a posthoc run', () => {
    const realtime = renderToStaticMarkup(<RunSummary run={run()}/>);
    assert.match(realtime, /aggregator \+2/);
    assert.match(realtime, /stalled: skeleton_inference/);
    const posthoc = renderToStaticMarkup(<RunSummary run={run({mode: 'posthoc', key: 'posthoc:p1', cameraGroupId: null})}/>);
    assert.doesNotMatch(posthoc, /aggregator \+2|stalled/);
    assert.match(posthoc, /whole posthoc run/);
});

test('the window reads the run to preselect from its hash', () => {
    assert.equal(requestedRunKey('#/pipeline-metrics?pipeline=posthoc%3Aabc-1'), 'posthoc:abc-1');
    assert.equal(requestedRunKey('#/pipeline-metrics'), null);
});

test('timing off says how to turn it on, and that real-time processing must restart', () => {
    const realtime = renderToStaticMarkup(<StateNotice state="timing-disabled" run={run({timingEnabled: false})}/>);
    assert.match(realtime, /off for this real-time pipeline/);
    assert.match(realtime, /gear next to the Real-time processing button/);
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

test('each capture step that the server sends shows as one row, with no list of step names', () => {
    const step = (n: number, p50: number | null, cadence = 'frame') =>
        ({kind: 'work', cadence, where: 'camera_loop', n, p50_ms: p50, p95_ms: p50, max_ms: p50});
    // As the server encodes it; a step id that this UI does not know shows the same way.
    const wire = {kind: 'pipeline_timing', version: 0, timestamp: 0, sequence: 1, mode: 'realtime', pipeline_id: 'p1',
        camera_group_id: 'group1', realtime_pipeline_active: true, log_pipeline_times_enabled: true, per_node: {}, per_camera: {},
        events: [], clock_domain: 'perf_counter', relay_perf_counter_ns: 0, dropped_timing_events: 0, node_lag: {},
        incomplete_frames: [], stale_nodes: [],
        capture_steps: {cam0: {opencv_retrieve: step(30, 4.2), jpeg_encode: step(30, 0.512)},
            cam1: {camera_sample_copy: step(30, 0.041), new_skellycam_step: step(0, null, 'event')}}};
    const store = new PipelineTimingStore();
    store.ingest(decodeMessage(encode(wire)) as PipelineTimingMessage, 0);
    const html = renderToStaticMarkup(<RunSummary run={store.runs(0)[0]}/>);
    const rows = [...html.matchAll(/<tr><td[^>]*>([^<]+)<\/td><td>skellycam<\/td>(.*?)<\/tr>/g)]
        .map(([, label, cells]) => [label, ...[...cells.matchAll(/>([^<]*)<\/td>/g)].map(([, cell]) => cell)]);
    assert.deepEqual(rows, [
        ['cam0 opencv_retrieve', '4.2', '238.1', 'p95 4.2, max 4.2', '30'],
        ['cam0 jpeg_encode', '0.512', '1953.1', 'p95 0.512, max 0.512', '30'],
        ['cam1 camera_sample_copy', '0.041', '24390.2', 'p95 0.041, max 0.041', '30'],
        ['cam1 new_skellycam_step', '–', '–', 'p95 –, max –', '0'],
    ]);
    // No capture summary (a posthoc run, or no camera): no capture row and no error.
    const posthoc = decodeMessage(encode({...wire, mode: 'posthoc', capture_steps: undefined})) as PipelineTimingMessage;
    assert.deepEqual(posthoc.capture_steps, {});
});
