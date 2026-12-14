// The "Skeleton detection pipeline" drop-down of the real-time processing settings (ADR-KFW1): each option sends the
// pair of `detector_type` and `rtmpose_pipeline` to the real realtime store. No server and no camera.
import {test, expect} from './fixtures/network-guard';
import {build} from 'esbuild';
import {resolve} from 'node:path';

test.use({channel: process.env.PLAYWRIGHT_CHANNEL || undefined});

test('the skeleton detection pipeline drop-down sets the detector and the RTMW pipeline in the real realtime store', async ({page}) => {
    page.on('pageerror', error => {throw error;});
    // Every request is intercepted; this test cannot contact the user's server.
    await page.route('**/*', route => route.fulfill({contentType: 'text/html',
        body: '<div id="root"></div>'}));
    await page.goto('https://skeleton-settings.test/');
    const bundle = await build({
        stdin: {contents: `
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import {store} from './src/store/store';
            import RealtimeProcessingSettings from './src/components/realtime-processing/RealtimeProcessingSettings';
            window.readPipelineConfig = () => store.getState().realtime.pipelineConfig;
            createRoot(document.getElementById('root')).render(
                <Provider store={store}><RealtimeProcessingSettings onClose={() => {}} /></Provider>);
        `, resolveDir: resolve('.'), loader: 'tsx'},
        bundle: true, write: false, outdir: 'skeleton-test-bundle', format: 'esm',
        // The development-only benchmark rows read import.meta.env, which Vite gives and esbuild does not.
        define: {'import.meta.env.DEV': 'false'},
        loader: {'.yaml': 'text', '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl'}, alias: {'@': resolve('src')},
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    const dialog = page.getByRole('dialog', {name: 'Real-time processing settings', exact: true});
    await expect(dialog).toBeVisible();
    const camera = () => page.evaluate(() => {
        const config = (window as any).readPipelineConfig().camera_node_config;
        return [config.detector_type, config.rtmpose_pipeline ?? 'default'];
    });
    const pipeline = dialog.getByRole('combobox', {name: 'Skeleton detection pipeline', exact: true});
    await expect(dialog.getByRole('combobox', {name: 'Pipeline', exact: true})).toHaveCount(0);
    expect(await pipeline.locator('option').allTextContents()).toEqual(['RTMW', 'RTMW high res', 'MediaPipe', 'Hands only (MediaPipe)']);
    await pipeline.selectOption('rtmpose_high_res');
    await expect.poll(camera).toEqual(['rtmpose', 'high_res']);
    await expect(dialog.getByText('Execution provider', {exact: true})).toBeVisible();
    // A MediaPipe option keeps the saved RTMW pipeline and has no execution provider.
    await pipeline.selectOption('mediapipe');
    await expect.poll(camera).toEqual(['mediapipe', 'high_res']);
    await expect(dialog.getByText('Execution provider', {exact: true})).toHaveCount(0);
    await pipeline.selectOption('rtmpose');
    await expect.poll(camera).toEqual(['rtmpose', 'default']);
    await expect(pipeline).toHaveValue('rtmpose');
});
