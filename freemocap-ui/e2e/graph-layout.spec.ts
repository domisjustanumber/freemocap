// The layout of the graph view of the Mocap processing window (camera runs of 2026-12-14):
// - A run-wide notice (the plan cannot be built, or the server refuses these settings) is in the flow above the graph
//   canvas. No wire and no node goes under it, so it does not cover the stage names in the node heads.
// - The name of each stage in the head of its node shows in full.
// Each check runs at the minimum window size of the app (800x600, `window-manager.ts`) and at a large size.
import {test, expect, type Page} from './fixtures/network-guard';
import {buildOnce} from './fixtures/bundle-once';
import path from 'node:path';
import {readFileSync} from 'node:fs';

const SERVER = 'http://localhost:53117';
const REFUSAL = '3D processing needs a calibration first.';
const PLAN = JSON.parse(readFileSync('src/components/processing-graph/fixtures/plan-full.json', 'utf8')).plan;

async function mountGraph(page: Page, width: number, height: number): Promise<string[]> {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({width, height});
    // No request reaches a real server: each one gets a fake answer.
    await page.route(`${SERVER}/**`, route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/onnx/execution_providers')) return route.fulfill({json: {providers: [{key: 'cpu', label: 'CPU',
            description: 'Runs on the processor.', usable: true, install_hint: null, uses_gpu: false, devices: []}],
        detector_takes_execution_provider: {rtmpose: true, mediapipe: false}}});
        if (url.pathname.endsWith('/stages')) return route.fulfill({json: {selected_run_id: 0, has_3d_data: false, runs: [{run_id: 0, groups: [{sensor_group: 'cameras',
            stages: {observations: false, triangulation: false, filtering: false, scale_fit: false, reconstruction: false}}]}]}});
        if (url.pathname.endsWith('/blender/detect')) return route.fulfill({json: {found: true, blender_exe_path: 'C:/Blender/blender.exe'}});
        if (url.pathname.endsWith('/processing/plan')) return route.fulfill({json: {plan: PLAN, errors: [REFUSAL]}});
        return route.fulfill({status: 204});
    });
    await page.route(`${SERVER}/`, route => route.fulfill({contentType: 'text/html', body: '<main id="root"></main>'}));
    await page.goto(`${SERVER}/`);
    const bundle = await buildOnce({
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import './src/styles/App.css';
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import {MemoryRouter} from 'react-router-dom';
            import {store} from './src/store/store';
            import {wsConnectionChanged} from './src/store/slices/connection/connection-slice';
            import {activeRecordingSet} from './src/store/slices/active-recording/active-recording-slice';
            import Modal from './src/components/mocap-setup/mocap-setup-modal';
            store.dispatch(wsConnectionChanged(true));
            store.dispatch(activeRecordingSet({recordingName: 'take', baseDirectory: 'C:/recordings', origin: 'browsed'}));
            createRoot(document.getElementById('root')!).render(<Provider store={store}><MemoryRouter>
                <Modal mode="playback"/>
            </MemoryRouter></Provider>);
        `},
        external: ['/images/*', '../images/*', '../assets/icons/import-icon.svg'],
        bundle: true, write: false, outdir: 'graph-layout-test', format: 'esm',
        alias: {'@': path.resolve('src')}, loader: {'.yaml': 'text', '.webp': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl'},
        plugins: [{name: 'external-boundaries', setup(builder) {
            builder.onResolve({filter: /^@\/services$/}, () => ({path: 'services', namespace: 'mock'}));
            builder.onResolve({filter: /useCalibration$/}, () => ({path: 'calibration', namespace: 'mock'}));
            builder.onResolve({filter: /ImportVideosModal$/}, () => ({path: 'import', namespace: 'mock'}));
            builder.onLoad({filter: /.*/, namespace: 'mock'}, args => ({loader: 'ts', resolveDir: path.resolve('.'), contents:
                args.path === 'services' ? `export const useElectronIPC=()=>({api:null,isElectron:false}); export const useServer=()=>({connectedCameraIds:[],isConnected:true,isFailed:false}); export const serverUrls={getHttpUrl:()=> '${SERVER}',endpoints:{onnxExecutionProviders:'${SERVER}/freemocap/onnx/execution_providers'}};` :
                args.path === 'import' ? 'export default function ImportModal(){return null;}' :
                `import {useAppSelector} from '@/store'; export const useCalibration=()=>({config:useAppSelector(state=>state.calibration.config),isLoading:false,isRecording:false,updateCalibrationConfig:()=>{}});`,
            }));
        }}],
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    return errors;
}

for (const [width, height] of [[800, 600], [1920, 1080]]) {
    test(`the graph notice covers no wire and each stage name shows in full at ${width}x${height}`, async ({page}) => {
        const errors = await mountGraph(page, width, height);
        const dialog = page.getByRole('dialog', {name: 'Mocap processing'});
        await dialog.getByRole('group', {name: 'View', exact: true}).getByRole('button', {name: 'Graph', exact: true}).click();
        const notice = dialog.getByRole('alert').filter({hasText: `Process cannot run with these settings: ${REFUSAL}`});
        await expect(notice).toBeVisible();
        const titles = dialog.locator('.pg-node-title');
        await expect(titles.first()).toBeVisible();
        await dialog.getByRole('button', {name: 'Fit all', exact: true}).click();
        await page.waitForTimeout(500);  // the camera animation of "Fit all"
        if (process.env.LAYOUT_SHOTS) await page.screenshot({path: path.join(process.env.LAYOUT_SHOTS, `graph-${width}x${height}.png`)});

        const canvas = (await dialog.locator('.pg-canvas').boundingBox())!;
        const box = (await notice.boundingBox())!;
        expect(box.y + box.height, 'the notice is above the graph canvas, not on it').toBeLessThanOrEqual(canvas.y);
        const cut = await titles.evaluateAll(nodes => nodes.filter(node => node.scrollWidth > node.clientWidth).map(node => node.textContent));
        expect(cut, 'stage names that do not show in full').toEqual([]);
        expect(errors).toEqual([]);
    });
}
