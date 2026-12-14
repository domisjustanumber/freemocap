// The live tiles and the connection status follow the connection state at once (ADR-TPG7):
// - When the socket closes, the connection goes to RECONNECTING. The provider clears the camera list (the tiles unmount)
//   and the connected flag at once, with no wait for the reconnect delay.
// - An open socket that gets no message for SILENCE_LIMIT_MS (15 s; the server sends `progress` every 0.5 s, but nothing
//   for up to 10 s while it loads its models) counts as a lost server: the provider drops the socket, which clears the same state, and connects again.
// - After a reconnect, the next messages restore the camera list with no page refresh.
// The page uses a fake transport and a fake clock. It opens no socket and makes no request.
import {test, expect} from './fixtures/network-guard';
import {build} from 'esbuild';
import path from 'node:path';

test.use({channel: process.env.PLAYWRIGHT_CHANNEL});

test('the tiles and the status clear at once on a lost connection and come back after a reconnect', async ({page}) => {
    const errors: string[] = [];
    page.on('pageerror', error => {errors.push(error.message);});
    await page.clock.install({time: 0});
    await page.setContent('<div id="root"></div>');
    const bundle = await build({
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import React, {useEffect} from 'react';
            import {createRoot} from 'react-dom/client';
            import {ServerContextProvider, useServer} from './src/services/server/ServerContextProvider';
            import {transports} from '@/services/server/transport/TransportService';
            import {store} from '@/store';
            function Probe(): React.ReactElement {
                const {isConnected, connectedCameraIds, connect} = useServer();
                useEffect(() => {connect();}, [connect]);
                return <output id="status">{(isConnected ? 'Connected' : 'Not connected') + ' (' + connectedCameraIds.length + ')'}</output>;
            }
            createRoot(document.getElementById('root')!).render(<ServerContextProvider><Probe /></ServerContextProvider>);
            const transport = () => transports[0];
            Object.assign(window, {harness: {
                open: () => transport().emitState('CONNECTED'),
                state: (state: string) => transport().emitState(state),
                frame: () => transport().fire('subscribeToImages', new ArrayBuffer(8), 1),
                message: () => transport().fire('subscribeToMessages', {kind: 'progress'}),
                calls: () => transport().calls.join(','),
                disconnects: () => store.actions.filter((a) => a.type === 'disconnected').length,
            }});
        `},
        bundle: true, write: false, format: 'esm', alias: {'@': path.resolve('src')},
        plugins: [{name: 'provider-boundaries', setup(builder) {
            builder.onResolve({filter: /^@\/store(?:\/.*)?$/}, args => ({path: args.path, namespace: 'store-stub'}));
            builder.onLoad({filter: /.*/, namespace: 'store-stub'}, () => ({loader: 'ts', contents: `
                const state = {connection: {serverPid: null}, pipelines: {recordingOwners: [], serverInstanceId: null, registryRevision: -1, activePipelines: {}}};
                export const store = {actions: [] as {type?: string}[], getState: () => state, dispatch(action): void {store.actions.push(action);}};
                export const PipelineType = {CALIBRATION: 'calibration', MOCAP: 'mocap'};
                export const PipelinePhase = {COMPLETE: 'complete', FAILED: 'failed', COLLECTING: 'collecting', SETTING_UP: 'setting_up'};
                export const recordingPlaybackInvalidated = (payload: object) => ({type: 'invalidate-playback', payload}), taskSnapshotReceived = (payload: object) => ({type: 'snapshot', payload});
                export const serverStateReceived = (payload: object) => ({type: 'state', payload});
                export const wsConnectionChanged = (payload: object) => ({type: 'connection', payload});
                export const serverDisconnected = () => ({type: 'disconnected'});
                export const streamErrorReceived = (payload: string) => ({type: 'stream-error', payload}), streamErrorCleared = () => ({type: 'stream-error-cleared'});
                export const modelsReceived = () => ({}), conventionReceived = () => ({}), camerasReceived = () => ({});
                export const loadCalibrationForRecording = () => ({type: 'load-calibration'}), fetchPlaybackBundle = () => ({type: 'load-playback'});
            `}));
            builder.onResolve({filter: /^@\/services$/}, () => ({path: 'services', namespace: 'services-stub'}));
            builder.onLoad({filter: /.*/, namespace: 'services-stub'}, () => ({loader: 'ts', contents: `
                export const serverUrls = {getWebSocketUrl: () => 'ws://test', setHost(): void {}, setPort(): void {}};
            `}));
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
            builder.onLoad({filter: /server-helpers[\\/]live-tiles\.ts$/}, () => ({loader: 'ts', contents: `
                export class LiveTiles {
                    present() {return {frameNumber: 1, cameraIds: ['camera-0', 'camera-1', 'camera-2']};}
                    getDisplaySizes() {return {};} attach() {return () => {};} getFps() {return null;}
                    getStatsText() {return null;} getCharucoText() {return null;} setSkeletonVisible(): void {}
                }
            `}));
            builder.onLoad({filter: /(?:framerate-store|log-store)\.ts$/}, () => ({loader: 'ts', contents: `
                class Service {start(): void {} dispose(): void {} clear(): void {} persistNow(): void {} add(): void {} updateBackend(): void {} recordFrontendFrame(): void {}}
                export {Service as FramerateStore, Service as LogStore};
            `}));
        }}],
    });
    await page.addScriptTag({content: bundle.outputFiles[0].text, type: 'module'});
    await page.clock.runFor(100);
    const status = page.locator('#status');
    const showFrames = async (): Promise<void> => {
        await page.evaluate(() => {const h = (window as any).harness; h.open(); h.message(); h.frame();});
        await page.clock.runFor(100);
        await expect(status).toHaveText('Connected (3)');
    };

    // A closed socket: the clock does not move, so the clear cannot wait for a timer.
    await showFrames();
    const before = await page.evaluate(() => (window as any).harness.disconnects());
    await page.evaluate(() => (window as any).harness.state('RECONNECTING'));
    await expect(status).toHaveText('Not connected (0)');
    expect(await page.evaluate(() => (window as any).harness.disconnects())).toBeGreaterThan(before);

    // Reconnect: fresh messages restore the tiles.
    await showFrames();

    // Regular messages keep the connection.
    for (let i = 0; i < 20; i++) {
        await page.evaluate(() => (window as any).harness.message());
        await page.clock.runFor(500);
    }
    await expect(status).toHaveText('Connected (3)');

    // 10 s with no message, as while the server loads its models: the connection and the tiles stay.
    await page.clock.runFor(10_000);
    await expect(status).toHaveText('Connected (3)');

    // An open socket with no message: within the limit (15 s) plus one check (1 s) the tiles and the status clear,
    // and the provider connects again.
    await page.clock.runFor(6100);
    await expect(status).toHaveText('Not connected (0)');
    expect(await page.evaluate(() => (window as any).harness.calls())).toBe('connect,disconnect,connect');

    // The next messages restore everything with no page refresh.
    await showFrames();
    expect(errors).toEqual([]);
});
