import {test, expect} from './fixtures/network-guard';
import {buildOnce} from './fixtures/bundle-once';
import path from 'node:path';

// The bolt of a camera row: dim when the camera is not in the realtime pipeline, white when it is in it but the pipeline
// does not run on it now, green only while the pipeline runs on it.
test('the realtime bolt shows out, in, and running now as three looks', async ({page}, testInfo) => {
    await page.route('http://localhost:53117/**', route => route.fulfill({status: 204}));
    await page.route('http://localhost:53117/', route => route.fulfill({contentType: 'text/html',
        body: '<main id="root" style="display:flex;gap:24px;padding:40px 320px"></main>'}));
    await page.goto('http://localhost:53117/');
    const bundle = await buildOnce({
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import './src/styles/App.css';
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import {createDefaultCameraConfig, detectCameras} from '@skellycam/cameras';
            import {store} from './src/store/store';
            import {serverStateReceived} from './src/store/slices/connection/connection-slice';
            import {cameraRealtimeToggled} from './src/store/slices/realtime-cameras/realtime-cameras-slice';
            import {RealtimeCameraSwitch} from './src/components/camera-tiles/RealtimeCameraSwitch';
            const cams = ['out', 'in'].map((id, index) => {
                const config = createDefaultCameraConfig(id, index, id);
                return {id, index, name: id, actualConfig: config, desiredConfig: config, connectionStatus: 'connected', selected: true, inGroup: true, deviceInfo: {}};
            });
            store.dispatch(detectCameras.fulfilled(cams as any, 'fake'));
            store.dispatch(cameraRealtimeToggled('out') as any);
            (window as any).run = (alive: boolean) => store.dispatch(serverStateReceived({server_pid: 1, state: {camera_groups: {},
                realtime_pipelines: [{id: 'p', camera_group_id: 'g', camera_ids: ['in'], alive, error: null, stop_cause: null}]}} as any));
            createRoot(document.getElementById('root')!).render(<Provider store={store}>
                <RealtimeCameraSwitch cameraId="out"/><RealtimeCameraSwitch cameraId="in"/></Provider>);
        `},
        external: ['/images/*', '../images/*', '../assets/icons/import-icon.svg'],
        bundle: true, write: false, outdir: 'realtime-camera-switch-test', format: 'esm',
        alias: {'@': path.resolve('src')}, loader: {'.yaml': 'text', '.webp': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl'},
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    const out = page.getByRole('button', {name: 'Realtime does not use this camera. Add to realtime pipeline'});
    const idle = page.getByRole('button', {name: 'Realtime will use this camera. Remove from realtime pipeline'});
    const running = page.getByRole('button', {name: 'Realtime is running on this camera. Remove from realtime pipeline'});
    await expect(out).toBeVisible();
    await expect(idle).toBeVisible();
    const colour = (button: typeof out) => button.locator('.icon').evaluate(icon => getComputedStyle(icon).backgroundColor);
    expect(await colour(out)).not.toBe(await colour(idle));
    await page.screenshot({path: testInfo.outputPath('bolts-idle.png'), clip: {x: 300, y: 20, width: 130, height: 70}, scale: 'device'});
    await page.evaluate(() => (window as any).run(true));
    await expect(running.locator('.icon')).toHaveClass(/live-active-icon/);
    await expect(out).toBeVisible();
    await page.screenshot({path: testInfo.outputPath('bolts-running.png'), clip: {x: 300, y: 20, width: 130, height: 70}});
    await page.evaluate(() => (window as any).run(false));
    await expect(idle).toBeVisible();
});
