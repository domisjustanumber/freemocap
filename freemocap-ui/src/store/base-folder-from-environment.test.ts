// Bundle with esbuild --bundle --platform=node --format=cjs, then node --test (tools/test-sdk-integration.mjs).
// While the environment variable FREEMOCAP_BASE_FOLDER is set, a saved recording folder and a saved active recording do
// not send new output out of the folder of the variable. The saved values stay, and are in force again without it.
import assert from 'node:assert/strict';
import {test} from 'node:test';

const SAVED = {
    'freemocap:recording.directory': JSON.stringify('D:\\real\\recordings'),
    'freemocap:activeRecording': JSON.stringify({recordingName: 'real-take', baseDirectory: 'D:/real/recordings', layoutPreset: 'canonical'}),
};
const files = new Map<string, string>(Object.entries(SAVED));
const electronAPI = {baseDataFolder: 'C:\\test-run', baseDataFolderFromEnvironment: true};
Object.assign(globalThis, {window: {electronAPI}, localStorage: {getItem: (key: string) => files.get(key) ?? null,
    setItem: (key: string, value: string) => files.set(key, value), removeItem: (key: string) => files.delete(key)}});
const settle = () => new Promise(resolve => setTimeout(resolve, 400)); // past the 300 ms save debounce

test('new output goes under the folder of the variable, and the saved folders stay as they were', async () => {
    const {store} = await import('@/store');
    const {recordingDirectoryChanged} = await import('./slices/recording/recording-slice');
    const {activeRecordingSet, selectActiveRecordingFullPath} = await import('./slices/active-recording/active-recording-slice');
    const {loadFromStorage} = await import('./persistence');
    assert.equal(store.getState().recording.recordingDirectory, 'C:\\test-run\\recordings');
    assert.equal(store.getState().recording.computed.fullRecordingPath, 'C:\\test-run\\recordings');
    assert.equal(store.getState().activeRecording.baseDirectory, 'C:\\test-run\\recordings');
    assert.equal(selectActiveRecordingFullPath(store.getState()), null);

    // A folder that the person picks is in force for the session only.
    store.dispatch(recordingDirectoryChanged('E:\\picked'));
    store.dispatch(activeRecordingSet({recordingName: 'test-take', origin: 'browsed', baseDirectory: 'E:/picked'}));
    await settle();
    assert.equal(store.getState().recording.recordingDirectory, 'E:\\picked');
    for (const [key, value] of Object.entries(SAVED)) assert.equal(files.get(key), value);

    electronAPI.baseDataFolderFromEnvironment = false;
    assert.equal(loadFromStorage('recording.directory', null), 'D:\\real\\recordings');
});
