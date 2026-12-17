// Two clients (the app and a browser tab) on one server, with different realtime sets (ADR-YPC3): only a change of the
// camera facts of a client (its tick, its realtime switch, a camera of its set that is lost or streams again) makes it
// restart real-time processing. A changed pipeline alone never restarts it.
// - A manual start in one client gives no restart in the other.
// - A lost camera reaches both clients: each acts at most once, and the server ends in a steady state.
// Each client is its own bundle of the store, so each has its own store and listeners.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createRequire} from 'node:module';

class MemoryStorage {
    readonly items = new Map<string, string>();
    getItem(key: string) { return this.items.get(key) ?? null; }
    setItem(key: string, value: string) { this.items.set(key, value); }
    removeItem(key: string) { this.items.delete(key); }
}
Object.defineProperty(globalThis, 'localStorage', {value: new MemoryStorage()});
Object.defineProperty(globalThis, 'window', {value: Object.assign(new EventTarget(), {electronAPI: undefined})});

const CLIENT = `
export {store} from './src/store/store';
export {serverStateReceived, wsConnectionChanged} from './src/store/slices/connection/connection-slice';
export {cameraRealtimeToggled} from './src/store/slices/realtime-cameras/realtime-cameras-slice';
export {calibrationLoadedFromBundle} from './src/store/slices/calibration';
export {applyRealtimePipeline} from './src/store/slices/realtime/realtime-thunks';
export {RESTART_SETTLE_MS} from './src/store/realtime-restart-listener';
export {detectCameras, createDefaultCameraConfig} from '@skellycam/cameras';
export {calibrationFixture} from './e2e/fixtures/calibration';
`;

// esbuild at run time, not in the bundle of this test
const {build} = createRequire(`${process.cwd()}/`)('esbuild') as typeof import('esbuild');

async function loadClient(name: string) {
    const outfile = `../.test-artifacts/realtime-two-clients/${name}.cjs`;
    await build({stdin: {contents: CLIENT, resolveDir: process.cwd(), loader: 'ts'}, outfile, bundle: true,
        platform: 'node', format: 'cjs', jsx: 'automatic', preserveSymlinks: true, external: ['cbor-extract'],
        loader: {'.yaml': 'text', '.css': 'empty', '.svg': 'dataurl'}, logLevel: 'error'});
    return createRequire(`${process.cwd()}/`)(outfile);
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('two clients with different sets do not restart each other', async () => {
    // The fake server: the cameras, one realtime pipeline, and each request of a client.
    const cams: Record<string, string> = {A: 'ready', B: 'ready', C: 'ready'};
    let pipeline = null as {id: string; camera_ids: string[]; alive: boolean} | null;
    let count = 0;
    const requests: string[] = [];
    const clients: Awaited<ReturnType<typeof loadClient>>[] = [];
    const appState = (client: Awaited<ReturnType<typeof loadClient>>) => client.serverStateReceived({server_pid: 1, state: {
        camera_groups: {g: {id: 'g', alive: true, recording_in_progress: false,
            configs: Object.fromEntries(Object.keys(cams).map((id, index) => [id, client.createDefaultCameraConfig(id, index, id)])),
            cameras: Object.fromEntries(Object.entries(cams).map(([id, state]) => [id, {status: {state}}]))}},
        realtime_pipelines: pipeline ? [{...pipeline, camera_group_id: 'g', error: pipeline.alive ? null : 'stopped',
            stop_cause: pipeline.alive ? null : 'cameras_changed'}] : [],
    }});
    const broadcast = () => setTimeout(() => clients.forEach(client => client.store.dispatch(appState(client))), 5);
    globalThis.fetch = async (input, init) => {
        const url = new URL(String(input instanceof Request ? input.url : input));
        const method = (input instanceof Request ? input.method : init?.method) ?? 'GET';
        if (url.pathname.endsWith('/detect')) {
            return new Response(JSON.stringify({cameras: Object.keys(cams).map((camera_id, index) => ({camera_id, index,
                name: camera_id, usb_link: 'USB 3', supported_modes: [], virtual: false}))}));
        }
        if (url.pathname.endsWith('/freemocap/realtime/apply')) {
            const sent = JSON.parse(String(input instanceof Request ? await input.text() : init?.body));
            const ids: string[] = sent.realtimeCameraIds ?? Object.keys(cams);
            requests.push(`start ${ids.join(',')}`);
            // As the server: an alive pipeline only takes the new config; else a new pipeline with the cameras.
            if (!pipeline?.alive) pipeline = {id: `p${++count}`, camera_ids: ids.filter(id => cams[id] === 'ready'), alive: true};
            broadcast();
            return new Response(JSON.stringify({pipeline_id: pipeline.id, camera_group_id: 'g', resolved_config: sent.realtimeConfig}));
        }
        if (url.pathname.endsWith('/freemocap/realtime/pipelines') && method === 'DELETE') {
            requests.push('close');
            pipeline = null;
            broadcast();
            return new Response('{}');
        }
        return new Response('{}');
    };

    clients.push(await loadClient('one'), await loadClient('two'));
    const [one, two] = clients;
    const settle = () => sleep(one.RESTART_SETTLE_MS * 3);
    for (const client of clients) {
        client.store.dispatch(client.calibrationLoadedFromBundle(client.calibrationFixture('C:/calibration.toml')));
        client.store.dispatch(client.wsConnectionChanged(true));
        await client.store.dispatch(client.detectCameras());
        client.store.dispatch(appState(client));
    }
    one.store.dispatch(one.cameraRealtimeToggled('C'));  // one: A and B; two: A, B and C
    await settle();
    assert.deepEqual(requests.splice(0), [], 'processing is off: nothing starts');

    // A manual start in one client: the other client does not restart it with its own set.
    await one.store.dispatch(one.applyRealtimePipeline(one.store.getState().realtime.pipelineConfig));
    await settle();
    await settle();
    assert.deepEqual(requests.splice(0), ['start A,B']);
    assert.deepEqual(pipeline?.camera_ids, ['A', 'B']);

    // A lost camera reaches both clients: each acts at most once, then the server is steady.
    cams.B = 'failed';
    pipeline = {...pipeline!, alive: false};
    broadcast();
    await settle();
    await settle();
    const made = requests.splice(0);
    assert.ok(made.length >= 1 && made.length <= 4, `a bounded number of requests: ${made}`);
    assert.equal(pipeline?.alive, true);
    await settle();
    await settle();
    assert.deepEqual(requests.splice(0), [], 'steady: no request after the restart');
});
