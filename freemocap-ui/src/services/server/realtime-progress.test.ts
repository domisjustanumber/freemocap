// The state of the "Real-time processing" control (ADR-M6VA):
// - `realtimeIndication` gives the state from the last messages of the server only. The newest `realtime_startup` task
//   is the task of `latestRealtimeTask` in the last task snapshot. The pipelines are `realtime_pipelines` of the last
//   `app_state`. `starting`: the newest task is `queued` or `running`. `failed`: else, the newest task is `failed`, and
//   its `result.pipeline_id` is null or names a pipeline that the server still holds; or a pipeline that the server
//   holds is not `alive` and has an `error`. `running`: else, a pipeline is `alive`. `off`: else.
// - "Fully started" is the `ready` status of the server start (task `complete`). The server sets it when the first
//   frame of the new pipeline with a tracking result reaches the client (`record_frame_delivery`), so the build of a
//   model engine shows as `starting`.
// - A start that the server refuses is a failed task with no pipeline, so the control shows `failed` (ADR-G19V).
// - A `failed` state ends when the server state changes: a new start (a new task), the removal of the failed pipeline
//   (a stop, or the close of its camera group), a disconnect, or a new server.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {latestRealtimeTask, realtimeIndication} from './realtime-progress';
import {TaskRegistrySnapshotSchema} from './transport/message-contract';

test('existing task store retains realtime progress without creating posthoc cards and accepts reconnect replay', async () => {
    await import('@/store');
    const {pipelinesSlice, taskSnapshotReceived} = await import('@/store/slices/pipelines/pipelines-slice');
    const {serverDisconnected} = await import('@/store/slices/connection/connection-slice');
    const snapshot=TaskRegistrySnapshotSchema.parse({server_instance_id:'00000000-0000-4000-8000-000000000001',revision:4,recording_owners:[],tasks:[
        {task_id:'startup:1',revision:1,task_type:'realtime_startup',recording:null,status:'running',progress:{phase:'warming_models',progress_fraction:null,detail:'warming'},cameras:[],created_at:'2026-11-02T10:00:00Z',updated_at:'2026-11-02T10:00:00Z',result:{status:'running',pipeline_id:'p'}},
        {task_id:'startup:2',revision:1,task_type:'realtime_startup',recording:null,status:'running',progress:{phase:'loading_models',progress_fraction:null,detail:'preparing'},cameras:[],created_at:'2026-11-02T10:01:00Z',updated_at:'2026-11-02T10:01:00Z',result:{status:'running',pipeline_id:'p'}},
    ]});
    const state=pipelinesSlice.reducer(undefined,taskSnapshotReceived(snapshot));
    assert.equal(state.realtimeTasks.length,2); assert.deepEqual(state.activePipelines,{}); assert.equal(state.snackbarVisible,false);
    assert.equal(latestRealtimeTask(state.realtimeTasks)?.task_id,'startup:2');
    assert.equal(latestRealtimeTask([]),null);
    const stale=pipelinesSlice.reducer(state,taskSnapshotReceived({...snapshot,revision:3,tasks:[]}));
    assert.equal(stale.realtimeTasks.length,2);
    const disconnected=pipelinesSlice.reducer(state,serverDisconnected());
    assert.deepEqual(disconnected.realtimeTasks,[]);
    assert.equal(pipelinesSlice.reducer(disconnected,taskSnapshotReceived(snapshot)).realtimeTasks.length,2);
    const newer={...snapshot.tasks[1],task_id:'startup:3',created_at:'2026-11-02T10:02:00Z'};
    assert.equal(latestRealtimeTask([newer,...snapshot.tasks])?.task_id,'startup:3');
    assert.equal(latestRealtimeTask([{...newer,created_at:'2026-11-02T10:02:00.000001Z'},
        {...newer,task_id:'startup:4',created_at:'2026-11-02T10:02:00.000002Z'}])?.task_id,'startup:4');
});

test('the control state comes from the newest start task and the pipelines of the server (ADR-M6VA)', () => {
    const task = (status: string, pipeline_id: string | null) => [{task_id: 'startup:1', revision: 1, task_type: 'realtime_startup',
        recording: null, status, progress: {phase: 'starting', progress_fraction: null, detail: ''}, cameras: [],
        created_at: '2026-12-08T10:00:00Z', updated_at: '2026-12-08T10:00:00Z', result: {status, pipeline_id}}] as never;
    const pipeline = (id: string, alive: boolean, error: string | null = null) => ({id, camera_group_id: 'g', camera_ids: [], alive, error});
    assert.equal(realtimeIndication([], []), 'off');
    assert.equal(realtimeIndication(task('queued', null), []), 'starting');
    assert.equal(realtimeIndication(task('running', 'p'), [pipeline('p', true)]), 'starting', 'alive while models load is not green');
    assert.equal(realtimeIndication(task('complete', 'p'), [pipeline('p', true)]), 'running');
    assert.equal(realtimeIndication([], [pipeline('p', true)]), 'running', 'a pipeline with no start task of this server');
    assert.equal(realtimeIndication(task('cancelled', 'p'), [pipeline('p', true)]), 'running', 'a stopped start keeps the running pipeline');
    assert.equal(realtimeIndication(task('failed', null), []), 'failed', 'a start that failed before a pipeline existed');
    assert.equal(realtimeIndication(task('failed', 'p'), [pipeline('p', false, 'exit 1')]), 'failed');
    assert.equal(realtimeIndication(task('failed', 'p'), []), 'off', 'a stop removed the failed pipeline');
    assert.equal(realtimeIndication(task('complete', 'p'), [pipeline('p', false, 'Model files not on this system.')]), 'failed',
        'a pipeline that stopped with an error');
    assert.equal(realtimeIndication(task('complete', 'p'), [pipeline('p', false)]), 'off');
});
