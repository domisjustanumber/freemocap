// The live tiles and the connection status follow the connection state at once (ADR-TPG7):
// - When the socket closes, the connection goes to RECONNECTING. The provider clears the camera list (the tiles unmount)
//   and the connected flag at once, with no wait for the reconnect delay.
// - An open socket that gets no message for SILENCE_LIMIT_MS (15 s; the server sends `progress` every 0.5 s, but nothing
//   for up to 10 s while it loads its models) counts as a lost server: the provider drops the socket, which clears the
//   same state, and connects again.
// - After a reconnect, the next messages restore the camera list with no page refresh.
// The camera list is the open cameras of the newest `app_state`. An image frame changes nothing in it, so a late frame
// cannot bring back the tile of a closed camera.
// The page uses the real store, a fake transport and a fake clock. It opens no socket, and the spec answers each request.
import {test, expect, type Page} from './fixtures/network-guard';
import {build} from 'esbuild';
import path from 'node:path';

async function openPage(page: Page): Promise<string[]> {
    const errors: string[] = [];
    page.on('pageerror', error => {errors.push(error.message);});
    await page.clock.install({time: 0});
    await page.route('http://app.test/', route => route.fulfill({contentType: 'text/html', body: '<div id="root"></div>'}));
    // The real store reads the recording list when the connection opens.
    await page.route(/\/freemocap\//, route => route.fulfill({json: []}));
    await page.goto('http://app.test/');
    const bundle = await build({preserveSymlinks: true, jsx: 'automatic',
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import {store} from '@/store';  // first, as in the app: the slices import each other
            import React, {useEffect} from 'react';
            import {createRoot} from 'react-dom/client';
            import {ServerContextProvider, useServer} from './src/services/server/ServerContextProvider';
            import {transports} from '@/services/server/transport/TransportService';
            import {createDefaultCameraConfig} from '@/store/slices/cameras/cameras-types';
            const cameras = (ids: string[], states: Record<string, string> = {}, alive = true) => ({camera_groups: {group: {
                id: 'group', alive, recording_in_progress: false,
                configs: Object.fromEntries(ids.map((id, index) => [id, {...createDefaultCameraConfig(id, index, id), camera_id: id}])),
                cameras: Object.fromEntries(ids.map(id => [id, {status: {state: states[id] ?? 'ready'}}]))}}, realtime_pipelines: []});
            function Probe(): React.ReactElement {
                const {isConnected, connectedCameraIds, connect} = useServer();
                useEffect(() => {connect();}, [connect]);
                return <output id="status">{(isConnected ? 'Connected' : 'Not connected') + ' (' + connectedCameraIds.join(', ') + ')'}</output>;
            }
            createRoot(document.getElementById('root')!).render(<ServerContextProvider><Probe /></ServerContextProvider>);
            const transport = () => transports[0];
            Object.assign(window, {harness: {
                open: () => transport().emitState('CONNECTED'),
                state: (state: string) => transport().emitState(state),
                frame: () => transport().fire('subscribeToImages', new ArrayBuffer(8), 1),
                message: () => transport().fire('subscribeToMessages', {kind: 'progress'}),
                calls: () => transport().calls.join(','),
                cameras: (...state: Parameters<typeof cameras>) => transport().fire('subscribeToAppState', {server_pid: 1, state: cameras(...state)}),
                noCameras: () => transport().fire('subscribeToAppState', {server_pid: 1, state: {camera_groups: {}, realtime_pipelines: []}}),
                serverPid: () => store.getState().connection.serverPid,
            }});
        `},
        bundle: true, write: false, format: 'esm', alias: {'@': path.resolve('src')}, loader: {'.css': 'empty', '.yaml': 'text'},
        define: {'import.meta.env': '{}'},
        plugins: [{name: 'provider-boundaries', setup(builder) {
            builder.onResolve({filter: /server-helpers\/websocket-connection$/}, () => ({path: 'socket', namespace: 'connection-stub'}));
            builder.onLoad({filter: /.*/, namespace: 'connection-stub'}, () => ({loader: 'ts', contents: `
                export const ConnectionState = {DISCONNECTED: 'DISCONNECTED', CONNECTING: 'CONNECTING', CONNECTED: 'CONNECTED', RECONNECTING: 'RECONNECTING', FAILED: 'FAILED'};
            `}));
            builder.onResolve({filter: /transport\/TransportService$/}, () => ({path: 'transport', namespace: 'transport-stub'}));
            builder.onLoad({filter: /.*/, namespace: 'transport-stub'}, () => ({loader: 'ts', contents: `
                export const transports: FakeTransport[] = [];
                class FakeTransport {
                    calls: string[] = [];
                    listeners = new Map<string, Set<(state: string) => void>>();
                    subscribers = new Map<string, Set<(...args: unknown[]) => void>>();
                    constructor() {
                        transports.push(this);
                        // Each subscribeTo* method of the real transport adds a subscriber.
                        return new Proxy(this, {get: (target, name) => name in target || typeof name !== 'string' || !name.startsWith('subscribeTo')
                            ? target[name] : (callback) => {
                                if (!target.subscribers.has(name)) target.subscribers.set(name, new Set());
                                target.subscribers.get(name)!.add(callback);
                                return () => target.subscribers.get(name)!.delete(callback);
                            }});
                    }
                    on(event: string, callback: (state: string) => void): void {if (!this.listeners.has(event)) this.listeners.set(event, new Set()); this.listeners.get(event)!.add(callback);}
                    off(event: string, callback: (state: string) => void): void {this.listeners.get(event)?.delete(callback);}
                    emitState(state: string): void {this.listeners.get('state-change')?.forEach(callback => callback(state));}
                    fire(name: string, ...args: unknown[]): void {this.subscribers.get(name)?.forEach(callback => callback(...args));}
                    connect(): void {this.calls.push('connect'); this.emitState('CONNECTING');}
                    disconnect(): void {this.calls.push('disconnect'); this.emitState('DISCONNECTED');}
                    send(): void {} reset(): void {} updateUrl(): void {}
                }
                export {FakeTransport as TransportService};
            `}));
            // The frames of this page hold no JPEG: an image payload reaches the provider and draws nothing.
            builder.onLoad({filter: /server-helpers[\\/]live-tiles\.ts$/}, () => ({loader: 'ts', contents: `
                export class LiveTiles {present() {return 1;} getDisplaySizes() {return {};}}
            `}));
            builder.onLoad({filter: /(?:framerate-store|log-store)\.ts$/}, () => ({loader: 'ts', contents: `
                class Service {start(): void {} dispose(): void {} clear(): void {} persistNow(): void {} add(): void {} updateBackend(): void {} recordFrontendFrame(): void {}}
                export {Service as FramerateStore, Service as LogStore};
            `}));
        }}],
    });
    await page.addScriptTag({content: bundle.outputFiles[0].text, type: 'module'});
    await page.clock.runFor(100);
    return errors;
}

test('the tiles and the status clear at once on a lost connection and come back after a reconnect', async ({page}) => {
    const errors = await openPage(page);
    const status = page.locator('#status');
    const showFrames = async (): Promise<void> => {
        await page.evaluate(() => {const h = (window as any).harness; h.open(); h.message(); h.cameras(['a', 'b', 'c']); h.frame();});
        await page.clock.runFor(100);
        await expect(status).toHaveText('Connected (a, b, c)');
    };
    // Time with no message, in steps of one check (1 s): `runFor` also runs each animation frame, which costs seconds of
    // real time, and one long `fastForward` is a tick more than 2 s late, which the watchdog takes as a frozen page.
    const silence = async (seconds: number): Promise<void> => {
        for (let second = 0; second < seconds; second++) await page.clock.fastForward(1000);
    };

    // A closed socket: the clock does not move, so the clear cannot wait for a timer.
    await showFrames();
    await page.evaluate(() => (window as any).harness.state('RECONNECTING'));
    await expect(status).toHaveText('Not connected ()');
    expect(await page.evaluate(() => (window as any).harness.serverPid())).toBeNull();

    // Reconnect: fresh messages restore the tiles.
    await showFrames();

    // Regular messages keep the connection.
    for (let i = 0; i < 20; i++) {
        await page.evaluate(() => (window as any).harness.message());
        await page.clock.runFor(500);
    }
    await expect(status).toHaveText('Connected (a, b, c)');

    // 10 s with no message, as while the server loads its models: the connection and the tiles stay.
    await silence(10);
    await expect(status).toHaveText('Connected (a, b, c)');

    // An open socket with no message: within the limit (15 s) plus one check (1 s) the tiles and the status clear,
    // and the provider connects again.
    await silence(6);
    await page.clock.fastForward(100);
    await expect(status).toHaveText('Not connected ()');
    expect(await page.evaluate(() => (window as any).harness.calls())).toBe('connect,disconnect,connect');

    // The next messages restore everything with no page refresh.
    await showFrames();
    expect(errors).toEqual([]);
});

test('the tiles and the count follow the cameras that the server states, and a late image brings no tile back', async ({page}) => {
    const errors = await openPage(page);
    const status = page.locator('#status');
    const state = async (...args: unknown[]): Promise<void> => {
        await page.evaluate(values => (window as any).harness.cameras(...values), args);
    };
    const frame = async (): Promise<void> => {
        await page.evaluate(() => (window as any).harness.frame());
        await page.clock.runFor(100);
    };
    await page.evaluate(() => (window as any).harness.open());
    await state(['a', 'b', 'c']);
    await frame();
    await expect(status).toHaveText('Connected (a, b, c)');

    // One camera closes while the others stream.
    await state(['a', 'c']);
    await expect(status).toHaveText('Connected (a, c)');
    await frame();
    await expect(status).toHaveText('Connected (a, c)');

    // A failed or dead camera stays in the group of the server, but it is not open.
    for (const broken of ['failed', 'dead']) {
        await state(['a', 'c'], {a: broken});
        await expect(status).toHaveText('Connected (c)');
    }

    // The cameras close: first the group is not alive, then it is gone. Then an old image comes.
    await state(['a', 'c'], {}, false);
    await expect(status).toHaveText('Connected ()');
    await page.evaluate(() => (window as any).harness.noCameras());
    await frame();
    await expect(status).toHaveText('Connected ()');

    // The cameras open again.
    await state(['a', 'b', 'c']);
    await expect(status).toHaveText('Connected (a, b, c)');
    expect(errors).toEqual([]);
});
