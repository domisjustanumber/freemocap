import {test, expect} from './fixtures/network-guard';
import {buildOnce} from './fixtures/bundle-once';
import path from 'node:path';

// A failed calibration shows its text one time, in the progress pop-up, with the labels of the connected cameras. The
// calibration panel and the error strip do not repeat it. A pop-up that the user closed during the run opens again.
test('a failed calibration shows its text one time, with the camera names', async ({page}, testInfo) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({width: 1280, height: 720});
    await page.route('http://localhost:53117/**', route => route.fulfill({status: 204}));
    await page.route('http://localhost:53117/', route => route.fulfill({contentType: 'text/html',
        body: '<main id="root" style="height:100vh;display:flex;flex-direction:column"></main>'}));
    await page.goto('http://localhost:53117/');
    const bundle = await buildOnce({
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import './src/styles/App.css';
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import {MemoryRouter} from 'react-router-dom';
            import {createDefaultCameraConfig, detectCameras} from '@skellycam/cameras';
            import {store} from './src/store/store';
            import {applyTaskSnapshot} from './src/services/server/task-progress';
            import {pipelineSnackbarHidden} from './src/store/slices/pipelines/pipelines-slice';
            import CalibrationModule from './src/components/pipeline-progress/calibration-progress/calibration-module';
            import OperationErrorBanner from './src/components/common/OperationErrorBanner';
            import Card from './src/components/pipeline-progress/PipelineProgressSnackbar';
            const cams = [['1625', 0, 'C930e'], ['3b2d', 1, 'c922'], ['3572', 2, 'Kiyo Pro']].map(([id, index, name]) => {
                const config = createDefaultCameraConfig(id as string, index as number, name as string);
                return {id, index, name, actualConfig: config, desiredConfig: config, connectionStatus: 'connected', selected: true, inGroup: true, deviceInfo: {}};
            });
            store.dispatch(detectCameras.fulfilled(cams as any, 'fake'));
            const w = window as any;
            w.send = (revision: number, status: string, detail: string) => applyTaskSnapshot({server_instance_id: '10000000-0000-4000-8000-000000000000',
                revision, recording_owners: [], tasks: [{task_id: 'calibration:take', task_type: 'calibration', revision, status,
                    recording: {base_directory: 'C:/recordings', recording_name: 'take', full_path: 'C:/recordings/take'},
                    progress: {phase: status === 'failed' ? 'failed' : 'setting_up', progress_fraction: 0, detail}, cameras: [],
                    created_at: '2026-12-16T00:00:00Z', updated_at: '2026-12-16T00:01:00Z'}]} as any, store.getState().pipelines, store.dispatch);
            w.closeCard = () => store.dispatch(pipelineSnackbarHidden());
            createRoot(document.getElementById('root')!).render(<Provider store={store}><MemoryRouter>
                <div style={{width: 360}}><CalibrationModule/></div><OperationErrorBanner/><Card/>
            </MemoryRouter></Provider>);
        `},
        external: ['/images/*', '../images/*', '../assets/icons/import-icon.svg'],
        bundle: true, write: false, outdir: 'calibration-failure-test', format: 'esm',
        alias: {'@': path.resolve('src')}, loader: {'.yaml': 'text', '.webp': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl'},
        plugins: [{name: 'external-boundaries', setup(builder) {
            builder.onResolve({filter: /^@\/services$/}, () => ({path: 'services', namespace: 'mock'}));
            builder.onLoad({filter: /.*/, namespace: 'mock'}, () => ({loader: 'ts', contents:
                `export const useElectronIPC=()=>({api:null,isElectron:false}); export const serverUrls={getHttpUrl:()=>'http://localhost:53117'};
                 export const useServer=()=>({connectedCameraIds:[],isConnected:true,isFailed:false,getBoardSeenAt:()=>null});`}));
        }}],
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    const card = page.locator('.snackbar-main-container-modal');
    await page.evaluate(() => (window as any).send(1, 'running', ''));
    await expect(card).toBeVisible();
    await page.evaluate(() => (window as any).closeCard());
    await expect(card).toHaveCount(0);

    await page.evaluate(() => (window as any).send(2, 'failed', 'Calibration needs at least two cameras that see the board, '
        + 'and only camera 357228 can be used. Camera 16252b: it never saw the board. Camera 3b2d0d: it never saw more than '
        + '6 corners of the board at once, and it needs 7. Show the board to at least two cameras at the same time, and '
        + 'record again. If the cameras did see it, check the board settings.'));
    await expect(page.getByText(/Calibration needs at least two cameras/)).toHaveCount(1);
    await expect(card).toContainText('only Camera 2 · Kiyo Pro can be used. Camera 0 · C930e: it never saw the board. '
        + 'Camera 1 · c922: it never saw more than 6 corners');
    await expect(page.locator('.toast-notification')).toHaveCount(0);
    await page.screenshot({path: testInfo.outputPath('calibration-failure.png')});
    expect(errors).toEqual([]);
});
