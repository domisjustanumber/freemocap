import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRecordingExport, exportOptionsErrorText, recordingExportUrl, RECORDING_BUSY_TEXT, waitForTaskResult} from './recording-exports';

test('export identity uses encoded recording paths and preserves kind-specific options', async () => {
    const path = 'C:\\recordings & trials\\clip 1';
    const url = new URL(recordingExportUrl(path, '/export-options'));
    assert.equal(url.pathname, '/freemocap/recordings/clip%201/export-options');
    assert.equal(url.searchParams.get('recording_parent_directory'), 'C:\\recordings & trials');
    const original = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
        assert.equal(new URL(String(input)).pathname, '/freemocap/recordings/clip%201/exports');
        assert.deepEqual(JSON.parse(String(init?.body)), {kind: 'blender', blenderExportConfig: {formats: ['fbx', 'bvh']}});
        return new Response(JSON.stringify({task_id: 'export:one'}), {status: 202});
    };
    try {
        assert.deepEqual(await createRecordingExport(path, {kind: 'blender', blenderExportConfig: {formats: ['fbx', 'bvh']}}), {task_id: 'export:one'});
    } finally {globalThis.fetch = original;}
});

test('task observation returns only completed results and surfaces cancellation or failure', async () => {
    const original = globalThis.fetch;
    try {
        for (const status of ['complete', 'failed', 'cancelled']) {
            globalThis.fetch = async input => {
                assert.ok(String(input).endsWith('/tasks/export%3Aone'));
                return new Response(JSON.stringify({status, result: {files: ['a.csv']}, error: null, progress: {detail: 'Stopped'}}));
            };
            if (status === 'complete') assert.deepEqual(await waitForTaskResult('export:one'), {files: ['a.csv']});
            else await assert.rejects(waitForTaskResult('export:one'), /Stopped/);
        }
        const stopped = new AbortController();
        stopped.abort(new Error('Observation stopped'));
        globalThis.fetch = async () => {throw new Error('Aborted observer must not issue a request');};
        await assert.rejects(waitForTaskResult('export:one', stopped.signal), /Observation stopped/);
    } finally {globalThis.fetch = original;}
});

test('a refused export-options read gives one sentence or the server message, never the raw JSON', async () => {
    const busy = {code: 'recording_busy', owner: {recording: {base_directory: 'C:\\data', recording_name: 'take', full_path: 'C:\\data\\take'}}};
    assert.equal(await exportOptionsErrorText(new Response(JSON.stringify(busy), {status: 409})), RECORDING_BUSY_TEXT);
    assert.equal(await exportOptionsErrorText(new Response(JSON.stringify({detail: busy}), {status: 409})), RECORDING_BUSY_TEXT);
    assert.equal(await exportOptionsErrorText(new Response(JSON.stringify({detail: 'Recording not found'}), {status: 404})), 'Recording not found');
    assert.equal(await exportOptionsErrorText(new Response(JSON.stringify({detail: {code: 'x', message: 'Saved runs are damaged'}}), {status: 422})), 'Saved runs are damaged');
    for (const body of [JSON.stringify({detail: {code: 'x', path: 'C:\\data'}}), 'Internal Server Error']) {
        assert.equal(await exportOptionsErrorText(new Response(body, {status: 500})), 'The export options could not be read (HTTP 500).');
    }
});

test('a recording is held only while the latest task snapshot lists its owner', async () => {
    await import('@/store');
    const {pipelinesSlice, taskSnapshotReceived, selectRecordingHeld} = await import('@/store/slices/pipelines/pipelines-slice');
    const owner = {task_id: 'mocap:1', recording: {base_directory: 'C:\\Data\\recordings', recording_name: 'take', full_path: 'C:\\Data\\recordings\\take'}};
    const snapshot = {server_instance_id: '00000000-0000-4000-8000-000000000001', revision: 1, recording_owners: [owner], tasks: []};
    const held = pipelinesSlice.reducer(undefined, taskSnapshotReceived(snapshot as never));
    const released = pipelinesSlice.reducer(held, taskSnapshotReceived({...snapshot, revision: 2, recording_owners: []} as never));
    const state = (pipelines: typeof held) => ({pipelines}) as never;
    assert.equal(selectRecordingHeld('c:/data/recordings/take/')(state(held)), true);
    assert.equal(selectRecordingHeld('C:\\Data\\recordings\\other')(state(held)), false);
    assert.equal(selectRecordingHeld(null)(state(held)), false);
    assert.equal(selectRecordingHeld('C:\\Data\\recordings\\take')(state(released)), false);
});
