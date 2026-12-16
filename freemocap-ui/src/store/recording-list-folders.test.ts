// The recording list holds the recordings of the default folder of the server, of the folder that new recordings are
// saved to and of the folder of the open recording. It has no double entry, the newest is first, and a folder that
// is missing or that fails does not break the list. A change of the save folder reads the list again.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const settle = async () => {for (let i = 0; i < 20; i++) await new Promise(resolve => setTimeout(resolve, 0));};
const entry = (path: string) => ({name: path.split('/').at(-1), path, video_count: 1, total_size_bytes: 1,
    created_timestamp: null, total_frames: 1, duration_seconds: 1, fps: 30, status_summary: null, status: null,
    layout_validation: null});

test('the list merges the default folder, the save folder and the folder of the open recording', async () => {
    const {store} = await import('@/store');
    const {wsConnectionChanged} = await import('@/store/slices/connection/connection-slice');
    const {recordingDirectoryChanged} = await import('@/store/slices/recording/recording-slice');
    const {activeRecordingSet} = await import('@/store/slices/active-recording/active-recording-slice');
    const {fetchAllRecordings} = await import('@/store/slices/recording-status/recording-status-thunks');
    const folders: Record<string, string[]> = {
        '': ['C:/default/2026-01-01_a', 'C:/default/2026-03-01_c'],
        'C:/save/session': ['C:/save/session/2026-12-16_new', 'C:/default/2026-03-01_c'],
        'C:/opened': ['C:/opened/2026-02-01_b'],
    };
    const reads: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = async (input) => {
        const url = new URL(String(input));
        if (!url.pathname.endsWith('/freemocap/recordings')) throw new Error('Unexpected request ' + input);
        const folder = url.searchParams.get('recording_parent_directory') ?? '';
        reads.push(folder);
        if (folder === 'C:/missing') return new Response('{"detail":"no"}', {status: 500});
        return new Response(JSON.stringify((folders[folder] ?? []).map(entry)), {status: 200});
    };
    try {
        store.dispatch(recordingDirectoryChanged('C:/save/session'));
        store.dispatch(wsConnectionChanged(true));
        await settle();
        await store.dispatch(fetchAllRecordings()).unwrap();
        assert.deepEqual(store.getState().recordingStatus.recordingsList.map(item => item.path),
            ['C:/save/session/2026-12-16_new', 'C:/default/2026-03-01_c', 'C:/default/2026-01-01_a']);

        // Opening a recording in another folder keeps the save folder in the list.
        store.dispatch(activeRecordingSet({recordingName: '2026-02-01_b', origin: 'browsed', baseDirectory: 'C:/opened'}));
        await settle();
        assert.deepEqual(store.getState().recordingStatus.recordingsList.map(item => item.path),
            ['C:/save/session/2026-12-16_new', 'C:/default/2026-03-01_c', 'C:/opened/2026-02-01_b',
                'C:/default/2026-01-01_a']);

        // A new save folder reads the list again by itself. A folder that fails does not break the list.
        reads.length = 0;
        store.dispatch(recordingDirectoryChanged('C:/missing'));
        await settle();
        assert.ok(reads.includes('C:/missing'));
        assert.deepEqual(store.getState().recordingStatus.recordingsList.map(item => item.path),
            ['C:/default/2026-03-01_c', 'C:/opened/2026-02-01_b', 'C:/default/2026-01-01_a']);
    } finally {
        globalThis.fetch = original;
    }
});
