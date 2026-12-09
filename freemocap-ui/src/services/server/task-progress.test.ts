import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applyTaskSnapshot, currentTask} from './task-progress';
import {TaskRegistrySnapshotSchema} from './transport/message-contract';

const recording = {base_directory: 'C:\\data', recording_name: 'take', full_path: 'C:\\data\\take'};
const task = (task_id: string, task_type: string, status: string, created_at: string, phase = status) =>
    ({task_id, revision: 1, task_type, recording, status, progress: {phase, progress_fraction: null, detail: phase}, cameras: [],
        created_at, updated_at: created_at});
const snapshot = (revision: number, tasks: unknown[]) => TaskRegistrySnapshotSchema.parse(
    {server_instance_id: '00000000-0000-4000-8000-000000000001', revision, recording_owners: [], tasks});

test('the current task of a type is the newest one that runs, else the newest one', () => {
    const old = task('mocap:1', 'mocap', 'complete', '2026-12-08T10:00:00Z');
    const running = task('mocap:2', 'mocap', 'running', '2026-12-08T10:01:00Z', 'processing_images');
    const later = task('mocap:3', 'mocap', 'failed', '2026-12-08T10:02:00Z');
    const {tasks} = snapshot(1, [later, running, old, task('cal:1', 'calibration', 'complete', '2026-12-08T10:03:00Z')]);
    assert.equal(currentTask(tasks, 'mocap')?.task_id, 'mocap:2');
    assert.equal(currentTask(tasks.filter(item => item.task_id !== 'mocap:2'), 'mocap')?.task_id, 'mocap:3');
    assert.equal(currentTask([], 'mocap'), null);
});

test('only the current task of each type sends its progress, and an end already applied is not sent again', async () => {
    await import('@/store');
    const {pipelinesSlice, taskSnapshotReceived} = await import('@/store/slices/pipelines/pipelines-slice');
    const progress = (state: ReturnType<typeof pipelinesSlice.reducer>, next: ReturnType<typeof snapshot>) => {
        const actions: {type: string; payload: {phase: string}}[] = [];
        applyTaskSnapshot(next, state, ((action: unknown) => {
            if (typeof action === 'object') actions.push(action as never);
        }) as never);
        return actions.filter(action => action.type.endsWith('ProgressReceived')).map(action => `${action.type} ${action.payload.phase}`);
    };
    const old = task('mocap:1', 'mocap', 'complete', '2026-12-08T10:00:00Z');
    const ended = snapshot(1, [old]);
    assert.deepEqual(progress(pipelinesSlice.reducer(undefined, {type: 'init'}), ended), ['mocap/posthocProgressReceived complete']);
    const afterEnd = pipelinesSlice.reducer(undefined, taskSnapshotReceived(ended));
    // A new revision (for example an export task) while no run is listed: the old end does not clear a newer start.
    assert.deepEqual(progress(afterEnd, snapshot(2, [old])), []);
    // A new run: the older complete task does not send "complete" during it.
    const running = snapshot(3, [old, task('mocap:2', 'mocap', 'running', '2026-12-08T10:01:00Z', 'processing_images')]);
    assert.deepEqual(progress(afterEnd, running), ['mocap/posthocProgressReceived processing_images']);
    const during = pipelinesSlice.reducer(afterEnd, taskSnapshotReceived(running));
    assert.deepEqual(progress(during, snapshot(4, [old, task('mocap:2', 'mocap', 'failed', '2026-12-08T10:01:00Z')])),
        ['mocap/posthocProgressReceived failed']);
});
