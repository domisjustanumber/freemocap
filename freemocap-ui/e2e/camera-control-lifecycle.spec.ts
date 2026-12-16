// The camera list of @skellycam/cameras with the camera host of FreeMoCap and the real store. The group controls follow
// the current server state through a disconnect and a reconnect, and a running exposure search sends no second request.
import {test, expect, type Page} from './fixtures/network-guard';
import {build} from 'esbuild';
import path from 'node:path';

test.beforeEach(async ({page}) => {
    await page.route('http://localhost:53117/', route => route.fulfill({
        contentType: 'text/html', body: '<div id="root"></div>',
    }));
    await page.route('http://localhost:53117/skellycam/camera/detect**', route => route.fulfill({json: {cameras: [
        {camera_id: 'camera', index: 0, name: 'Test camera', virtual: false, usb_link: 'USB 3', supported_modes: []}]}}));
    await page.goto('http://localhost:53117/');
    const bundle = await build({preserveSymlinks: true, stdin: {contents: `
        import React from 'react';
        import {createRoot} from 'react-dom/client';
        import {Provider} from 'react-redux';
        import {store} from './src/store';
        import {CameraConfigSidebarPanel, CamerasHostProvider, createDefaultCameraConfig, detectCameras} from '@skellycam/cameras';
        import {camerasHost} from './src/store/cameras-host';
        import {ServerContext} from './src/services/server/server-context';
        import {serverStateReceived} from './src/store/slices/connection/connection-slice';
        const config = createDefaultCameraConfig('camera', 0, 'Test camera');
        const server = {isConnected: true, connectedCameraIds: [], gridCameraIds: [], setTile() {}, getTileTimings: () => ({})};
        window.setCameraConnection = (connected, pipelineAlive) => store.dispatch(serverStateReceived({
            kind: 'app_state', server_pid: 1, state: {
                camera_groups: connected ? {current: {id: 'current', alive: true, configs: {camera: config},
                    cameras: {camera: {status: {state: 'ready'}}}, recording_in_progress: false}} : {},
                realtime_pipelines: pipelineAlive === undefined ? [] : [{id: 'pipeline',
                    camera_group_id: 'previous', camera_ids: ['camera'], alive: pipelineAlive}],
            },
        }));
        store.dispatch(detectCameras()).then(() => { window.testStore = store; });
        createRoot(document.getElementById('root')).render(<Provider store={store}><CamerasHostProvider host={camerasHost}>
            <ServerContext.Provider value={server}><CameraConfigSidebarPanel/></ServerContext.Provider>
        </CamerasHostProvider></Provider>);
    `, resolveDir: path.resolve('.'), loader: 'tsx'}, bundle: true, write: false,
        outdir: 'camera-controls-test-bundle', format: 'esm', jsx: 'automatic',
        loader: {'.yaml': 'text'}, alias: {'@': path.resolve('src')},
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else if (file.path.endsWith('.js')) await page.addScriptTag({type: 'module', content: file.text});
    }
    await expect.poll(() => page.evaluate(() => Boolean((window as any).testStore))).toBe(true);
});

const iconButton = (page: Page, icon: string) => page.locator('button').filter({has: page.locator(`.${icon}`)});

test('The group controls and the display pause follow the server state through a disconnect and a reconnect', async ({page}) => {
    await expect(iconButton(page, 'stream-icon')).toHaveCount(1);
    await expect(iconButton(page, 'autoexposure-icon')).toHaveCount(0);
    await page.evaluate(() => (window as any).setCameraConnection(true));
    await expect(iconButton(page, 'autoexposure-icon')).toBeEnabled();
    await iconButton(page, 'pause-icon').click();
    await expect(iconButton(page, 'play-icon')).toHaveCount(1);
    await page.evaluate(() => (window as any).setCameraConnection(false));
    await expect(iconButton(page, 'stream-icon')).toHaveCount(1);
    await expect(iconButton(page, 'autoexposure-icon')).toHaveCount(0);
    await page.evaluate(() => (window as any).setCameraConnection(true));
    await expect(iconButton(page, 'autoexposure-icon')).toBeEnabled();
});

test('The exposure search cannot start a second request while it runs', async ({page}) => {
    let requests = 0;
    let release = () => {};
    await page.route('http://localhost:53117/skellycam/camera/group/exposure/auto', async route => {
        requests += 1;
        await new Promise<void>(resolve => { release = resolve; });
        await route.fulfill({json: {camera_configs: {}, results: {}, warnings: []}});
    });
    await page.evaluate(() => (window as any).setCameraConnection(true));
    await iconButton(page, 'autoexposure-icon').click();
    await expect(iconButton(page, 'loader-icon')).toBeDisabled();
    await expect.poll(() => requests).toBe(1);
    release();
    await expect(iconButton(page, 'autoexposure-icon')).toBeEnabled();
    expect(requests).toBe(1);
});

test('Stopped reconstruction is not reported as connected', async ({page}) => {
    await page.evaluate(() => (window as any).setCameraConnection(true, true));
    await expect.poll(() => page.evaluate(() => (window as any).testStore.getState().realtime.isConnected)).toBe(true);
    await page.evaluate(() => (window as any).setCameraConnection(true, false));
    await expect.poll(() => page.evaluate(() => (window as any).testStore.getState().realtime.isConnected)).toBe(false);
    expect(await page.evaluate(() => (window as any).testStore.getState().realtime.pipelineId)).toBeNull();
});
