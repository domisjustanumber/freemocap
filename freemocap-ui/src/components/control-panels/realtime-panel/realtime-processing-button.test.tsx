// The control shows the state (ADR-M6VA). `starting`: `loader-icon`, which turns. `running`: `live-active-icon` and the
// green label (the only green state). `failed`: `stop-alert-icon` in the danger colour. `off`: `live-icon`. The
// accessible description is "Starting", "Running", "Failed" or "Off". While this client has a request of the slice open
// (`isLoading`, `applyPending`) and the server reports no start, the control shows `loader-icon` with "Waiting for the
// server". With `prefers-reduced-motion: reduce`, the icon does not turn. The label, the title, `aria-pressed`, the
// click and the enabled state do not change. A `failed` state is not a mode: the next click sends a new request with
// the current settings. `stopped` (a camera change stopped the pipeline, not a failure): the idle `live-icon`, with the
// description "Stopped: the cameras changed" (ADR-C1H1, ADR-P2FR).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import {Provider} from 'react-redux';
import {store} from '@/store';
import {RealtimeProcessingButton} from './RealtimeProcessingButton';
import {taskSnapshotReceived} from '@/store/slices/pipelines/pipelines-slice';
import {serverDisconnected, serverStateReceived, wsConnectionChanged} from '@/store/slices/connection/connection-slice';
import {applyRealtimePipeline} from '@/store/slices/realtime/realtime-thunks';
import type {TaskRegistrySnapshot} from '@/services/server/transport/message-contract';

const SERVER_A = '00000000-0000-4000-8000-00000000000a', SERVER_B = '00000000-0000-4000-8000-00000000000b';
let revision = 0;
const tasks = (server: string, ...list: [string, string, string | null][]) => store.dispatch(taskSnapshotReceived({
    server_instance_id: server, revision: ++revision, recording_owners: [],
    tasks: list.map(([id, status, pipeline], index) => ({task_id: id, revision: 1, task_type: 'realtime_startup', recording: null,
        status, progress: {phase: 'starting', progress_fraction: null, detail: 'starting'}, cameras: [],
        created_at: `2026-12-08T10:0${index}:00Z`, updated_at: `2026-12-08T10:0${index}:00Z`,
        result: {status, pipeline_id: pipeline}})),
} as unknown as TaskRegistrySnapshot));
const pipelines = (...list: {id: string; alive: boolean; error?: string; stop_cause?: string; execution_providers?: {execution_provider: string; label: string; short_name: string}[]}[]) => store.dispatch(serverStateReceived({server_pid: 1,
    state: {camera_groups: {}, realtime_pipelines: list.map(p => ({camera_group_id: 'g', camera_ids: [], ...p}))}} as never));
const render = () => renderToStaticMarkup(<Provider store={store}>
    <RealtimeProcessingButton connected={store.getState().realtime.isConnected} loading={store.getState().realtime.isLoading} onToggle={() => {}}/>
</Provider>);
const shows = (icon: string, status: string, green: boolean) => {
    const html = render();
    assert.ok(html.includes(`icon-size-20 ${icon}`), `${icon} in ${html}`);
    assert.ok(html.includes(`>${status}</span>`), `${status} in ${html}`);
    assert.equal(html.includes(' activated'), green, `green ${green} in ${html}`);
    assert.ok(html.includes('aria-label="Real-time processing"') && html.includes('>Real-time processing</p>'));
    assert.ok(!html.includes('disabled'));
};

test('the control is green only when the server reports the start ready, turns while it starts, and is red when it failed', () => {
    store.dispatch(wsConnectionChanged(true));
    shows('live-icon', 'Off', false);
    tasks(SERVER_A, ['startup:1', 'running', null]);
    shows('loader-icon', 'Starting', false);
    // the pipeline is alive while its models load: not yet green
    tasks(SERVER_A, ['startup:1', 'running', 'p1']);
    pipelines({id: 'p1', alive: true});
    shows('loader-icon', 'Starting', false);
    tasks(SERVER_A, ['startup:1', 'complete', 'p1']);
    shows('live-active-icon', 'Running', true);
    // a camera change stops it: neutral, same label, not disabled (ADR-C1H1)
    pipelines({id: 'p1', alive: false, error: 'Real-time processing stopped because a camera was opened or closed.',
        stop_cause: 'cameras_changed'});
    shows('live-icon', 'Stopped: the cameras changed', false);
    // a new start fails: red, same label, not disabled
    tasks(SERVER_A, ['startup:1', 'complete', 'p1'], ['startup:2', 'failed', 'p2']);
    pipelines({id: 'p2', alive: false, error: 'Model files not on this system.'});
    shows('stop-alert-icon', 'Failed', false);
    // the next click: an open request turns, then the server's new start
    store.dispatch(applyRealtimePipeline.pending('request-3', store.getState().realtime.pipelineConfig));
    shows('loader-icon', 'Waiting for the server', false);
    tasks(SERVER_A, ['startup:2', 'failed', 'p2'], ['startup:3', 'running', null]);
    shows('loader-icon', 'Starting', false);
    // the server restarts during the start: a fresh message of the new server, no refresh
    store.dispatch(serverDisconnected());
    shows('live-icon', 'Off', false);
    store.dispatch(wsConnectionChanged(true));
    tasks(SERVER_B);
    pipelines();
    shows('live-icon', 'Off', false);
    // the late answer of the request of the old server changes nothing
    store.dispatch(applyRealtimePipeline.rejected(new Error('Failure from old server'), 'request-3', store.getState().realtime.pipelineConfig));
    shows('live-icon', 'Off', false);
    store.dispatch(applyRealtimePipeline.fulfilled({pipeline_id: 'p3', camera_group_id: 'g',
        resolved_config: store.getState().realtime.pipelineConfig} as never, 'request-3', store.getState().realtime.pipelineConfig));
    shows('live-icon', 'Off', false);
});

test('while it runs, a chip after the label names the EPs of its loaded models with skellytracker\'s short names, and the tooltip has the labels', () => {
    const chip = () => render().match(/<span aria-hidden="true" class="chip outline realtime-ep-chip">([^<]*)<div[^]*?<p[^>]*>([^<]*)<\/p>/)?.slice(1);
    const gpu = {execution_provider: 'gpu-ep', label: 'Golden GPU EP', short_name: 'Golden'},
        other = {execution_provider: 'other-ep', label: 'Other EP', short_name: 'Other'};
    store.dispatch(wsConnectionChanged(true));
    tasks(SERVER_A, ['startup:9', 'running', 'p9']);
    // starting, with the EPs already known: no chip until it runs
    pipelines({id: 'p9', alive: true, execution_providers: [gpu]});
    assert.equal(chip(), undefined);
    tasks(SERVER_A, ['startup:9', 'complete', 'p9']);
    // running before the models report an EP: no empty chip
    pipelines({id: 'p9', alive: true, execution_providers: []});
    assert.equal(chip(), undefined);
    pipelines({id: 'p9', alive: true, execution_providers: [gpu, other]});
    assert.deepEqual(chip(), ['Golden + Other', 'The tracking models run on Golden GPU EP + Other EP']);
    assert.ok(render().includes('>Running on Golden GPU EP + Other EP</span>'));
    // idle: no chip, and the label and description stay the same
    pipelines();
    tasks(SERVER_A);
    shows('live-icon', 'Off', false);
    assert.equal(chip(), undefined);
});
