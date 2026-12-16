// The client reads the recording list again with `fetchAllRecordings` in three cases (ADR-WHQ3): a recording ends
// (`isRecording` goes from true to false while the connection is connected); the playback page opens
// (`PlaybackPage.tsx`); and the connection to the server becomes connected, which covers a late server and a server
// restart. It also does so when a processing task releases a recording: the server gives no facts of a recording while a task owns
// it. The listener `recording-list-listener.ts` does each case but the second.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const settle = async () => {for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0));};

test('the recording list is read again when the connection connects, a recording ends and a task releases a recording', async () => {
    const {store} = await import('@/store');
    const {wsConnectionChanged, serverStateReceived} = await import('@/store/slices/connection/connection-slice');
    const {taskSnapshotReceived} = await import('@/store/slices/pipelines/pipelines-slice');
    const {fetchAllRecordings} = await import('@/store/slices/recording-status/recording-status-thunks');
    const original = globalThis.fetch;
    let reads = 0;
    globalThis.fetch = async (input) => {
        if (String(input).includes('/freemocap/recordings')) {
            // One read of the list reads each of its folders; count the read of the default folder.
            if (!String(input).includes('recording_parent_directory')) reads++;
            return new Response('[]', {status: 200});
        }
        throw new Error('Unexpected request ' + input);
    };
    const snapshot = (recording_in_progress: boolean) => store.dispatch(serverStateReceived(
        {server_pid: 1, state: {camera_groups: {g: {configs: {}, recording_in_progress}}, realtime_pipelines: []}} as never));
    try {
        store.dispatch(wsConnectionChanged(true));
        await settle();
        assert.equal(reads, 1);
        snapshot(true);
        await settle();
        assert.equal(reads, 1);
        snapshot(false);
        await settle();
        assert.equal(reads, 2);

        // A task owns a recording, then releases it while an older read still runs: that answer can be too old.
        const tasks = (revision: number, owners: string[]) => store.dispatch(taskSnapshotReceived({server_instance_id: 's', revision,
            tasks: [], recording_owners: owners.map(full_path => ({task_id: 't', recording: {full_path}}))} as never));
        tasks(1, ['/recordings/take']);
        await settle();
        assert.equal(reads, 2);
        void store.dispatch(fetchAllRecordings());
        tasks(2, []);
        await settle();
        assert.equal(reads, 4);
    } finally {
        globalThis.fetch = original;
    }
});
