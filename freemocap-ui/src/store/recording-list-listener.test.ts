import assert from 'node:assert/strict';
import {test} from 'node:test';

const settle = async () => {for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0));};

test('the recording list is read again when the connection connects and when a recording ends', async () => {
    const {store} = await import('@/store');
    const {wsConnectionChanged, serverStateReceived} = await import('@/store/slices/connection/connection-slice');
    const original = globalThis.fetch;
    let reads = 0;
    globalThis.fetch = async (input) => {
        if (String(input).includes('/freemocap/recordings')) {
            reads++;
            return new Response('[]', {status: 200});
        }
        throw new Error('Unexpected request ' + input);
    };
    const snapshot = (recording_in_progress: boolean) => store.dispatch(serverStateReceived(
        {server_pid: 1, state: {camera_groups: {g: {recording_in_progress}}, realtime_pipelines: []}} as never));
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
    } finally {
        globalThis.fetch = original;
    }
});
