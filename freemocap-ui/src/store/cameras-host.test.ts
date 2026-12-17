// What FreeMoCap gives @skellycam/cameras, and the camera state that FreeMoCap keeps itself (ADR-RS8B, ADR-XAK5, ADR-E9BT):
// - The host sends the four camera routes through the SDK of the server.
// - The camera reducer of the package takes the app_state message, the loss of the server and the end of a recording of
//   FreeMoCap, also the two rescan counts of skellycam.
// - The stored settings of FreeMoCap before the package (`freemocap-camera-settings`, with `realtimeEnabled` and
//   `settingsVersion`) convert one time: the ticks, the settings and the rotation stay for the package, and the realtime
//   choice goes to `freemocap:cameras.realtimeEnabled`. Text that does not parse stays for the package.
// - The realtime pipeline includes a camera only while it is ticked; an untick keeps the choice; the switch acts only on
//   a ticked camera; a virtual camera is never included. "Reset all" turns each camera on again.
// - A refused camera turn-on (the package) and a refused realtime start (FreeMoCap) with the 409 `camera-unchecked`
//   open the pop-up of an unchecked camera model.
// - The stored virtual-camera filter of the old app (`false`) stays; each detect sends it; only the package writes it.
// - The host says that a detect is blocked only while the start check or the full benchmark runs (ADR-D5NG).
import assert from 'node:assert/strict';
import {test} from 'node:test';

class MemoryStorage {
    readonly items = new Map<string, string>();
    getItem(key: string) { return this.items.get(key) ?? null; }
    setItem(key: string, value: string) { this.items.set(key, value); }
    removeItem(key: string) { this.items.delete(key); }
}
const OLD = {
    A: {selected: true, realtimeEnabled: false, settingsVersion: 2,
        desiredConfig: {rotation: 1, exposure_mode: 'MANUAL', exposure: -6, resolution: {width: 640, height: 480}, framerate: 30}},
    B: {selected: false, realtimeEnabled: true, desiredConfig: {rotation: 2, framerate: -1}},
};
const storage = new MemoryStorage();
storage.setItem('freemocap-camera-settings', JSON.stringify(OLD));
const FILTER_KEY = 'freemocap:cameras.filterVirtualCameras';
storage.setItem(FILTER_KEY, 'false');  // the old app stored the check box "Include virtual cameras" as this JSON value
Object.defineProperty(globalThis, 'localStorage', {value: storage});
Object.defineProperty(globalThis, 'window', {value: Object.assign(new EventTarget(), {electronAPI: undefined})});

type Call = {method: string; path: string; query: string; body: unknown};
const calls: Call[] = [];
let answer: (call: Call) => Response = () => new Response('{}');
globalThis.fetch = async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const body = input instanceof Request ? await input.text() : init?.body;
    const call = {method: (input instanceof Request ? input.method : init?.method) ?? 'GET', path: url.pathname, query: url.search,
        body: body ? JSON.parse(String(body)) : undefined};
    calls.push(call);
    return answer(call);
};
const detected = (cameras: {camera_id: string; index: number; virtual?: boolean}[]) =>
    new Response(JSON.stringify({cameras: cameras.map(camera => ({name: `Camera ${camera.camera_id}`, usb_link: 'USB 3',
        supported_modes: [], virtual: false, ...camera}))}));

const load = async () => {
    const {store} = await import('@/store');
    const cameras = await import('@skellycam/cameras');
    const {camerasHost} = await import('@/store/cameras-host');
    const connection = await import('@/store/slices/connection/connection-slice');
    const realtime = await import('@/store/slices/realtime-cameras/realtime-cameras-slice');
    const camera = (id: string) => store.getState().cameras.cameras.find(item => item.id === id)!;
    const tick = (id: string) => store.dispatch({type: 'cameras/cameraSelectionToggled', payload: id});
    return {store, cameras, camerasHost, connection, realtime, camera, tick};
};

test('the old stored settings convert one time: ticks, settings and rotation for the package, the realtime choice apart', async () => {
    const {store, cameras, realtime, camera} = await load();
    assert.deepEqual(JSON.parse(storage.getItem('freemocap:cameras.realtimeEnabled')!), {A: false, B: true});
    const converted = JSON.parse(storage.getItem('freemocap-camera-settings')!);
    assert.deepEqual(converted.A, {selected: true, desiredConfig: OLD.A.desiredConfig}, 'only the two FreeMoCap fields go');
    assert.equal(realtime.loadRealtimeChoices(storage).A, false, 'a second load reads the converted form');
    assert.deepEqual(JSON.parse(storage.getItem('freemocap-camera-settings')!), converted, 'a second load changes nothing');
    assert.deepEqual(store.getState().realtimeCameras.enabled, {A: false, B: true});

    answer = () => detected([{camera_id: 'A', index: 0}, {camera_id: 'B', index: 1}]);
    await store.dispatch(cameras.detectCameras());
    assert.equal(camera('A').selected, true);
    assert.equal(camera('B').selected, false);
    assert.equal(camera('A').desiredConfig.rotation, 1);
    assert.equal(camera('A').desiredConfig.exposure, -6);
    assert.deepEqual(camera('A').desiredConfig.resolution, {width: 640, height: 480});
    assert.equal(camera('B').desiredConfig.rotation, 2);
    assert.equal(camera('B').desiredConfig.framerate, 30, 'an old automatic rate loads as 30');

    const bad = new MemoryStorage();
    bad.setItem('freemocap-camera-settings', '{not json');
    assert.deepEqual(realtime.loadRealtimeChoices(bad), {});
    assert.equal(bad.getItem('freemocap-camera-settings'), '{not json', 'text that does not parse stays for the package');
    assert.equal(bad.getItem('freemocap:cameras.realtimeEnabled'), null);
});

test('the four camera routes go through the SDK of the server', async () => {
    const {camerasHost} = await load();
    calls.length = 0;
    answer = () => new Response('{}');
    await camerasHost.server.detect('?user_act=true', {filterVirtual: true, userAct: true});
    await camerasHost.server.detect('?new_only=true', {filterVirtual: true, newOnly: true});
    await camerasHost.server.apply({camera_configs: {}, retry_camera_ids: []});
    await camerasHost.server.searchExposure(['A']);
    await camerasHost.server.searchExposure();
    await camerasHost.server.closeAll();
    assert.deepEqual(calls.map(call => `${call.method} ${call.path}${call.query}`), [
        'POST /skellycam/camera/detect?filter_virtual=true&user_act=true',
        'POST /skellycam/camera/detect?filter_virtual=true&new_only=true',
        'POST /skellycam/camera/group/apply',
        'POST /skellycam/camera/group/exposure/auto',
        'POST /skellycam/camera/group/exposure/auto',
        'DELETE /skellycam/camera/group/close/all',
    ]);
    assert.deepEqual(calls[2].body, {camera_configs: {}, retry_camera_ids: []});
    assert.deepEqual(calls[3].body, {camera_ids: ['A']});
    assert.equal(calls[4].body, null);
});

test('an apply that gets no answer ends after the limit with a text for the user, and the given signal still ends it', async () => {
    const {camerasHost} = await load();
    const {APPLY_LIMIT_S, APPLY_LIMIT_TEXT} = await import('@/store/cameras-host');
    const realFetch = globalThis.fetch, realTimeout = AbortSignal.timeout;
    // a server that never answers: the request ends only when its signal aborts
    globalThis.fetch = (input, init) => new Promise((_resolve, reject) => {
        const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
        signal?.addEventListener('abort', () => reject(signal.reason));
    });
    const limits: number[] = [];
    const ends: AbortController[] = [];
    AbortSignal.timeout = (ms: number) => { limits.push(ms); const end = new AbortController(); ends.push(end); return end.signal; };
    try {
        const waiting = camerasHost.server.apply({camera_configs: {}});
        ends[0].abort(new DOMException('timed out', 'TimeoutError'));
        await assert.rejects(waiting, {message: APPLY_LIMIT_TEXT});
        assert.deepEqual(limits, [APPLY_LIMIT_S * 1000]);
        assert.ok(APPLY_LIMIT_S >= 120, 'longer than the 30 s open and 30 s warm-up waits of skellycam with a detection');
        const caller = new AbortController();
        const cancelled = camerasHost.server.apply({camera_configs: {}}, caller.signal);
        caller.abort(new Error('cancelled by the caller'));
        await assert.rejects(cancelled, {message: 'cancelled by the caller'});
    } finally {
        globalThis.fetch = realFetch;
        AbortSignal.timeout = realTimeout;
    }
});

test('the camera reducer takes the app_state, the loss of the server and the end of a recording of FreeMoCap', async () => {
    const {store, connection, camera} = await load();
    const {createDefaultCameraConfig} = await import('@skellycam/cameras');
    const group = {id: 'g', configs: {A: createDefaultCameraConfig('A', 0, 'Camera A')},
        cameras: {A: {status: {state: 'ready'}}}, alive: true, recording_in_progress: false};
    store.dispatch(connection.serverStateReceived({server_pid: 7, state: {camera_groups: {g: group as never},
        realtime_pipelines: [], device_changes: 2, detected_changes: 2}}));
    assert.equal(camera('A').inGroup, true);
    assert.equal(camera('A').connectionStatus, 'connected');
    assert.equal(store.getState().cameras.deviceChanges, 2);
    assert.equal(store.getState().cameras.detectedChanges, 2);
    // a detect keeps only the stored settings of the cameras it finds: B stays for the next test
    answer = () => detected([{camera_id: 'A', index: 0}, {camera_id: 'B', index: 1}]);
    await store.dispatch((await import('@skellycam/cameras')).detectCameras());
    assert.equal(store.getState().cameras.deviceChangesSeen, 2);
    const {stopRecording} = await import('@/store/slices/recording/recording-thunks');
    store.dispatch(stopRecording.fulfilled(null as never, 'r'));
    assert.equal(store.getState().cameras.deviceChangesSeen, null, 'the end of a recording lets a refused rescan run');
    store.dispatch(connection.serverStateReceived({server_pid: 7, state: {camera_groups: {}, realtime_pipelines: []}}));
    assert.equal(camera('A').inGroup, false);
    assert.equal(store.getState().cameras.deviceChanges, null, 'an absent count is null: no automatic detection');
    store.dispatch(connection.serverStateReceived({server_pid: 7, state: {camera_groups: {g: group as never}, realtime_pipelines: []}}));
    store.dispatch(connection.serverDisconnected());
    assert.equal(camera('A').inGroup, false, 'a lost server leaves no camera in a group');
});

test('the realtime pipeline includes a camera only while it is ticked, and the switch acts only on a ticked camera', async () => {
    const {store, cameras, realtime, camera, tick} = await load();
    answer = () => detected([{camera_id: 'A', index: 0}, {camera_id: 'B', index: 1}, {camera_id: 'C', index: 2},
        {camera_id: 'V', index: 3, virtual: true}]);
    await store.dispatch(cameras.detectCameras());
    const included = () => realtime.selectRealtimeCameraIds(store.getState());
    assert.deepEqual(included(), ['C'], 'A was taken out before, B is not ticked, V is virtual');
    store.dispatch(realtime.cameraRealtimeToggled('B'));
    assert.equal(store.getState().realtimeCameras.enabled.B, true, 'the switch of a camera that is not ticked changes nothing');
    tick('B');
    store.dispatch(realtime.cameraRealtimeToggled('A'));
    assert.deepEqual(included(), ['A', 'B', 'C']);
    store.dispatch(realtime.cameraRealtimeToggled('B'));
    tick('B');
    tick('B');
    assert.deepEqual(included(), ['A', 'C'], 'an untick and a tick keep a choice of off');
    tick('A');
    assert.deepEqual(included(), ['C'], 'an untick takes the camera out');
    tick('A');
    assert.deepEqual(included(), ['A', 'C'], 'a tick shows the kept choice again');
    tick('V');
    assert.equal(camera('V').selected, false);
    assert.equal(realtime.isRealtimeIncluded(camera('V'), {}), false, 'a virtual camera is never included');
    await store.dispatch(cameras.resetCameraSettings());
    assert.deepEqual(store.getState().realtimeCameras.enabled, {}, '"Reset all" turns each camera on again');
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(JSON.parse(storage.getItem('freemocap:cameras.realtimeEnabled')!), {}, 'the choices are stored');
});

test('a refused camera turn-on and a refused realtime start with camera-unchecked open the pop-up', async () => {
    const {store, cameras, tick} = await load();
    const {CAMERA_UNCHECKED_EVENT} = cameras;
    const {realtimeUnchecked} = await import('@/store/certify-unchecked-listener');
    const {applyRealtimePipeline} = await import('@/store/slices/realtime/realtime-thunks');
    const {refusalError, serializeRefusal} = await import('@/store/slices/thunk-helpers');
    const models = [{device: '046d:085c', product: 'C922 Pro Stream Webcam', name: 'Logitech C922', camera_ids: ['A']}];
    const events: unknown[] = [];
    window.addEventListener(CAMERA_UNCHECKED_EVENT, event => events.push((event as CustomEvent).detail));
    if (!store.getState().cameras.cameras.find(camera => camera.id === 'A')?.selected) tick('A');
    answer = () => new Response(JSON.stringify({detail: {code: 'camera-unchecked', message: 'refused', models}}), {status: 409});
    await store.dispatch(cameras.camerasConnectOrUpdate({kind: 'connect'}));
    assert.deepEqual(events, [{models}], 'the package sends the event of a camera turn-on, with no action');

    const refused = (code: string) => serializeRefusal(refusalError('refused', {detail: {code, message: 'refused', models}}));
    const start = applyRealtimePipeline.rejected(null, 'r', {} as never);
    assert.deepEqual(realtimeUnchecked({...start, error: refused('camera-unchecked')}), {action: 'realtime', models});
    store.dispatch({...start, error: refused('camera-unchecked')});
    assert.deepEqual(events[1], {action: 'realtime', models}, 'a refused realtime start sends the event with its action');
    for (const code of ['pipelines-running', 'start-check-required', 'quick-check-running']) {
        assert.equal(realtimeUnchecked({...start, error: refused(code)}), null, 'another refusal opens nothing');
    }
    assert.equal(realtimeUnchecked({type: 'other/rejected', error: refused('camera-unchecked')}), null);
});

test('a stored choice of the old app to list the virtual cameras stays, and each detect sends it', async () => {
    const {store, cameras} = await load();
    assert.equal(cameras.selectFilterVirtualCameras(store.getState()), false, 'the stored false of the old app loads');
    calls.length = 0;
    answer = () => detected([{camera_id: 'A', index: 0}, {camera_id: 'V', index: 3, virtual: true}]);
    await store.dispatch(cameras.detectCameras());
    assert.equal(calls[0].query, '?filter_virtual=false');
    assert.ok(store.getState().cameras.cameras.some(camera => camera.id === 'V'), 'the virtual camera is listed');
    assert.equal(storage.getItem(FILTER_KEY), 'false', 'a load and a detect do not write the setting');
    store.dispatch(cameras.filterVirtualCamerasToggled());
    assert.equal(storage.getItem(FILTER_KEY), 'true', 'the package writes the setting');
    assert.ok(!store.getState().cameras.cameras.some(camera => camera.id === 'V'), 'the filter takes the virtual row out');
    calls.length = 0;
    await store.dispatch(cameras.detectCameras());
    assert.equal(calls[0].query, '?filter_virtual=true');
    store.dispatch(cameras.filterVirtualCamerasToggled());
    assert.equal(storage.getItem(FILTER_KEY), 'false');
});

test('the host says that a detect is blocked only while the start check or the full benchmark runs', async () => {
    const {store, camerasHost, connection} = await load();
    const blocked = (certification: unknown) => {
        store.dispatch(connection.serverStateReceived({server_pid: 7, state: {camera_groups: {}, realtime_pipelines: [],
            ...(certification === undefined ? {} : {certification: certification as never})}}));
        return camerasHost.live(store.getState()).detectBlocked;
    };
    assert.equal(blocked(undefined), false, 'no certification state yet');
    assert.equal(blocked({run: null}), false, 'no check runs');
    assert.equal(blocked({run: {level: 'quick', items: [], state: 'running', done: 0}}), true, 'the start check');
    assert.equal(blocked({run: {level: 'full', items: [], state: 'cancelling', done: 3}}), true, 'the full benchmark, also while it ends');
    assert.equal(blocked({run: {level: 'quick', items: [{execution_provider: 'cpu', device_key: null}], state: 'running', done: 0}}),
        false, 'the check of one EP opens no camera, so the server takes a detect');
    const state = store.getState();
    assert.equal(camerasHost.live(state).cameraGroups, state.connection.cameraGroups, 'the groups are the array of the store');
});
