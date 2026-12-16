// Real-time processing follows a change of its camera set (realtime-restart-listener.ts, ADR-YPC3). The set is each
// camera that is ticked, is in the realtime set, streams, and is not benched.
// - While processing runs, or a camera change stopped it, a different set restarts it with the set. A running pipeline
//   closes first. The start sends `realtimeCameraIds` and no camera configs: it opens, closes and retries no camera.
// - Only a change of the camera facts of this client causes a restart: its tick, its realtime switch, or a camera of its
//   set that is lost or streams again while it stays in the group. A changed pipeline alone never causes a restart
//   (realtime-two-clients.test.ts). The change stays pending while the restart waits; it is cleared when the restart is
//   sent, when the alive set already fits, at a stop by the user, and when processing is off or failed.
// - When processing is off or failed, a change of the set starts nothing.
// - When the user takes the last camera out of the set, processing stops. A start with an empty set is refused; it is
//   not a start with all cameras. An empty camera list (no detection yet) changes nothing.
// - A camera that stops streaming leaves the set; processing goes on with the cameras that stream. A camera that
//   streams again, and that the user still has ticked and in the realtime set, comes back with a restart. With no
//   camera left it stays stopped with its notice; the first camera that streams again starts it. A Close of a lost
//   camera is an untick: no restart when it is already out of the pipeline, and it comes back only at the next tick.
// - A restart waits 500 ms after the last change (quick changes end in one restart with the last set), and while a
//   realtime request, a start, a camera request or the open of a camera of the set runs. The close and the start of one
//   restart are one step. A stop by the user wins over a restart that waits or runs. A refused close is not tried again
//   until the plan changes.
// - A camera that is lost two times in 60 s does not come back by itself, until the user changes it, stops, or
//   processing ends.
// - During a recording no restart starts; it waits for the end of the take.
import assert from 'node:assert/strict';
import {test} from 'node:test';

class MemoryStorage {
    readonly items = new Map<string, string>();
    getItem(key: string) { return this.items.get(key) ?? null; }
    setItem(key: string, value: string) { this.items.set(key, value); }
    removeItem(key: string) { this.items.delete(key); }
}
Object.defineProperty(globalThis, 'localStorage', {value: new MemoryStorage()});
Object.defineProperty(globalThis, 'window', {value: Object.assign(new EventTarget(), {electronAPI: undefined})});

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const calls: string[] = [];
let holdClose: Promise<void> | null = null;
globalThis.fetch = async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
    const body = input instanceof Request ? await input.text() : init?.body;
    if (url.pathname.endsWith('/detect')) {
        return new Response(JSON.stringify({cameras: ['A', 'B', 'C'].map((camera_id, index) => ({camera_id, index,
            name: `Camera ${camera_id}`, usb_link: 'USB 3', supported_modes: [], virtual: false}))}));
    }
    if (url.pathname.endsWith('/freemocap/realtime/apply')) {
        const sent = JSON.parse(String(body));
        calls.push(`start ${sent.realtimeCameraIds?.join(',')}${sent.cameraConfigs ? ' with configs' : ''}`);
        return new Response(JSON.stringify({pipeline_id: 'p', camera_group_id: 'g', resolved_config: sent.realtimeConfig}));
    }
    if (url.pathname.endsWith('/freemocap/realtime/pipelines') && method === 'DELETE') {
        calls.push('close');
        if (holdClose) await holdClose;
        return new Response('{}');
    }
    return new Response('{}');
};

test('real-time processing restarts after a change of its camera set, and only then', async () => {
    const {store} = await import('@/store');
    const {detectCameras, createDefaultCameraConfig} = await import('@skellycam/cameras');
    const {serverStateReceived, wsConnectionChanged} = await import('@/store/slices/connection/connection-slice');
    const {cameraRealtimeToggled} = await import('@/store/slices/realtime-cameras/realtime-cameras-slice');
    const {closePipeline} = await import('@/store/slices/realtime/realtime-thunks');
    const {realtimeUserStopped, RESTART_SETTLE_MS} = await import('@/store/realtime-restart-listener');
    const settle = () => sleep(RESTART_SETTLE_MS + 300);
    const taken = () => calls.splice(0);
    let pipeline = 0;
    /** One app_state of the server: the state of each camera in the group, and the realtime pipeline. */
    const server = (states: Record<string, string>, pipelines: {cameras: string[]; alive: boolean}[], recording = false) =>
        store.dispatch(serverStateReceived({server_pid: 1, state: {
            camera_groups: {g: {id: 'g', alive: true, recording_in_progress: recording,
                configs: Object.fromEntries(Object.keys(states).map((id, index) => [id, createDefaultCameraConfig(id, index, `Camera ${id}`)])),
                cameras: Object.fromEntries(Object.entries(states).map(([id, state]) => [id, {status: {state}}]))} as never},
            realtime_pipelines: pipelines.map(item => ({id: `p${++pipeline}`, camera_group_id: 'g', camera_ids: item.cameras,
                alive: item.alive, error: item.alive ? null : 'stopped', stop_cause: item.alive ? null : 'cameras_changed'})),
        }}));
    const running = (cameras: string[]) => ({cameras, alive: true});
    const stoppedByChange = (cameras: string[]) => ({cameras, alive: false});
    const ALL = {A: 'ready', B: 'ready', C: 'ready'};

    const {calibrationLoadedFromBundle} = await import('@/store/slices/calibration');
    const {calibrationFixture} = await import('../../e2e/fixtures/calibration');
    const {applyRealtimePipeline} = await import('@/store/slices/realtime/realtime-thunks');
    // A loaded calibration lets each start skip the calibration request.
    store.dispatch(calibrationLoadedFromBundle(calibrationFixture('C:/calibration.toml')));
    store.dispatch(wsConnectionChanged(true));
    await store.dispatch(detectCameras());
    server(ALL, [running(['A', 'B', 'C'])]);
    await settle();
    assert.deepEqual(taken(), [], 'no change, no restart');

    // Lose one of three: the camera process ends, its ring closes, and the server stops the pipeline.
    server({...ALL, C: 'failed'}, [stoppedByChange(['A', 'B', 'C'])]);
    await settle();
    assert.deepEqual(taken(), ['start A,B'], 'it carries on with the two cameras that stream, and opens no camera');
    server({...ALL, C: 'failed'}, [running(['A', 'B'])]);
    await settle();
    assert.deepEqual(taken(), []);

    // The camera streams again (a new ring stops the pipeline): it comes back.
    server(ALL, [stoppedByChange(['A', 'B'])]);
    await settle();
    assert.deepEqual(taken(), ['start A,B,C']);
    server(ALL, [running(['A', 'B', 'C'])]);

    // A flapping camera: the second loss within a minute benches it; its return does not take it back.
    server({...ALL, C: 'failed'}, [stoppedByChange(['A', 'B', 'C'])]);
    await settle();
    assert.deepEqual(taken(), ['start A,B']);
    server({...ALL, C: 'failed'}, [running(['A', 'B'])]);
    server(ALL, [running(['A', 'B'])]);
    await settle();
    assert.deepEqual(taken(), [], 'the flapping camera does not come back by itself');

    // The realtime switch takes B out: a restart with A and C is due, but the user stops first. The stop wins.
    store.dispatch(cameraRealtimeToggled('B'));
    store.dispatch(realtimeUserStopped());
    await store.dispatch(closePipeline());
    server({...ALL}, []);
    await settle();
    assert.deepEqual(taken(), ['close'], 'only the stop of the user');

    // Lose the last camera: it stays stopped with its notice; the first camera that streams again starts it.
    store.dispatch(cameraRealtimeToggled('C'));  // only A stays in the realtime set
    server({...ALL}, [running(['A'])]);
    await settle();
    assert.deepEqual(taken(), []);
    server({...ALL, A: 'failed'}, [stoppedByChange(['A'])]);
    await settle();
    assert.deepEqual(taken(), [], 'no camera left: nothing starts');
    server({...ALL}, [stoppedByChange(['A'])]);
    await settle();
    assert.deepEqual(taken(), ['start A']);

    // A stop by the user while the close of a restart runs: no start follows.
    server({...ALL}, [running(['A'])]);
    let release = () => {};
    holdClose = new Promise(resolve => { release = resolve; });
    store.dispatch(cameraRealtimeToggled('C'));
    await settle();
    assert.deepEqual(taken(), ['close']);
    store.dispatch(realtimeUserStopped());
    release();
    holdClose = null;
    await sleep(0);
    server({...ALL}, []);
    await settle();
    assert.deepEqual(taken(), [], 'the stop of the user wins');

    // Off: a change of the set starts nothing.
    store.dispatch(cameraRealtimeToggled('C'));
    store.dispatch(cameraRealtimeToggled('C'));
    await settle();
    assert.deepEqual(taken(), []);

    // During a recording the restart waits for the end of the take.
    server({...ALL}, [running(['A', 'C'])], true);
    store.dispatch(cameraRealtimeToggled('B'));
    await settle();
    assert.deepEqual(taken(), [], 'no restart during a take');
    server({...ALL}, [running(['A', 'C'])], false);
    await settle();
    assert.deepEqual(taken(), ['close', 'start A,B,C']);
    server({...ALL}, [running(['A', 'B', 'C'])]);

    // A Close of a lost camera (an untick) when it is already out of the pipeline: no restart.
    server({...ALL, C: 'failed'}, [stoppedByChange(['A', 'B', 'C'])]);
    await settle();
    assert.deepEqual(taken(), ['start A,B']);
    server({...ALL, C: 'failed'}, [running(['A', 'B'])]);
    // The camera list sends the request of a tick (no list is shown here): its end, and the camera leaves the group.
    const settled = () => store.dispatch({type: 'cameras/selectionSettled'});
    store.dispatch({type: 'cameras/cameraSelectionToggled', payload: 'C'});
    settled();
    server({A: 'ready', B: 'ready'}, [running(['A', 'B'])]);
    await settle();
    assert.deepEqual(taken(), [], 'the Close causes no restart');
    // The replugged camera streams again, but it is not ticked: realtime processing does not take it back.
    server(ALL, [running(['A', 'B'])]);
    await settle();
    assert.deepEqual(taken(), []);
    // The user ticks it again: it opens (a new ring stops the pipeline) and comes back.
    store.dispatch({type: 'cameras/cameraSelectionToggled', payload: 'C'});
    settled();
    server(ALL, [stoppedByChange(['A', 'B'])]);
    await settle();
    assert.deepEqual(taken(), ['start A,B,C']);
    server(ALL, [running(['A', 'B', 'C'])]);

    // Taking the last camera out of the set stops processing: no start with "all cameras".
    for (const id of ['A', 'B', 'C']) store.dispatch(cameraRealtimeToggled(id));
    await settle();
    assert.deepEqual(taken(), ['close']);
    server(ALL, []);
    const refused = await store.dispatch(applyRealtimePipeline(store.getState().realtime.pipelineConfig));
    assert.ok(applyRealtimePipeline.rejected.match(refused), 'a start with an empty set is refused');
    assert.deepEqual(taken(), []);
});
