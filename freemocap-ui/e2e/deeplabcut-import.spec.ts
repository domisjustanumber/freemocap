import {test, expect, type Page} from '@playwright/test';
import {build} from 'esbuild';
import {resolve} from 'node:path';

test.use({channel: process.env.PLAYWRIGHT_CHANNEL || process.env.FREEMOCAP_TEST_BROWSER_CHANNEL || undefined});

const FOLDER = 'C:/lab/openfield-2026-12-27';
const license = {id: 'unknown', parts: [{id: 'unknown', terms: 'unknown'}], url: null, terms: 'unknown'};
const file = {id: 'mouse:640x480-fp32', filename: '640x480_b3_fp32.onnx', size: '640x480', precision: 'fp32', bytes: 95e6, place: 'own', downloadable: false, path: 'C:/data/mouse.onnx'};
const MOUSE_MODEL = {id: 'mouse@deeplabcut', name: 'My mouse', version: '1.0.0', finds: ['keypoint_detector'], point_count: 4, source: 'user', channel: 'user', made_by_user: true,
    experimental: false, problem: null, files: [file], license: {model: license, datasets: [], training_note: null}, commercial_use: 'unknown', training: 'unknown', used_by: ['mouse@deeplabcut'], own_file: 'C:/data/mouse.yaml'};
const MOUSE = {key: 'mouse@deeplabcut', name: 'My mouse', description: '4 points of a DeepLabCut project.', version: '1.0.0', source: 'user', channel: 'user', is_default: false,
    made_by_user: true, experimental: false, problem: null, files: [file.id], models: [MOUSE_MODEL.id], ready: true, removes: [], shares: [], own_file: 'C:/data/mouse.pipeline.yaml', commercial_use: 'unknown', training: 'unknown'};
const OFFER = {key: MOUSE.key, name: MOUSE.name, description: MOUSE.description, version: '1.0.0', is_default: false, experimental: false, made_by_user: true, problem: null,
    recording_problem: null, needs_download: false, needs_execution_provider: true, detector_type: 'dlc'};
const PERSON = {...OFFER, key: 'person@skellytracker', name: 'Whole body', description: 'Finds the points of a person.', is_default: true, made_by_user: false, detector_type: 'rtmpose'};

const TAKEN = 'my Mouse is on this computer already. These other pipelines use it and stop working when you replace it: copy@user.';

async function open(page: Page) {
    const server = {installed: false, imported: false, polls: 0, job: null as Record<string, unknown> | null, imports: [] as Record<string, unknown>[]};
    const started = (kind: string, name: string | null, phase: string) => {
        server.polls = 0;
        return server.job = {kind, name, state: 'running', phase, bytes_done: 0, bytes_total: null, error: null, files: []};
    };
    page.on('pageerror', error => {throw error;});
    await page.route('**/*', async route => {
        const url = route.request().url(), method = route.request().method();
        if (url.endsWith('/onnx/library')) return route.fulfill({json: {folder: 'C:/data/downloads', download: server.job, library: {
            pipelines: server.imported ? [MOUSE] : [], models: server.imported ? [MOUSE_MODEL] : [], execution_providers: [],
            deeplabcut_converter: {installed: server.installed, reason: null, download_bytes: 350e6, disk_bytes: 1.4e9}, sources: [], skipped_sources: [], online: true}}});
        if (url.endsWith('/freemocap/plugins')) return route.fulfill({json: {plugins: [], folder: 'C:/data/downloads/plugins', launch: null, download: null}});
        if (url.endsWith('/onnx/deeplabcut/converter')) return route.fulfill({status: 202, json: started('deeplabcut_converter', null, 'install')});
        if (url.endsWith('/onnx/deeplabcut/project')) {
            const {folder} = route.request().postDataJSON();
            return folder === FOLDER ? route.fulfill({json: {task: 'openfield', runs: ['shuffle1', 'shuffle2'], run: null, video_sizes: [[640, 480], [320, 240]]}})
                : route.fulfill({status: 409, json: {detail: 'This folder has no config.yaml, so it is not a DeepLabCut project.'}});
        }
        if (url.endsWith('/onnx/deeplabcut/import')) {
            const request = route.request().postDataJSON();
            server.imports.push(request);
            if (server.imported && !request.replace) return route.fulfill({status: 412, json: {detail: TAKEN}});
            return route.fulfill({status: 202, json: started('deeplabcut_import', 'My mouse', 'convert')});
        }
        if (url.endsWith('/onnx/pipelines/download') && method === 'GET') {
            if (server.job && ++server.polls >= 2) {
                const isImport = server.job.kind === 'deeplabcut_import';
                if (isImport) server.imported = true; else server.installed = true;
                server.job = {...server.job, state: 'done', name: isImport ? MOUSE.key : null};
            }
            return route.fulfill({json: server.job});
        }
        if (url.includes('/onnx/pipelines/setup')) return route.fulfill({json: {uses_execution_provider: true, precisions: [], execution_providers: [], auto: 'cpu', auto_stopped: null,
            auto_instead: '', auto_install: null, auto_note: null, description_error: null, missing_files: [], missing_bytes: null, missing_hosts: [], download: null}});
        return route.fulfill({contentType: 'text/html', body: '<div id="root"></div>'});
    });
    await page.addInitScript(() => {
        const answers = (window as any).pickerAnswers = [] as string[];
        (window as any).electronAPI = {baseDataFolder: 'C:/fixture', invoke: async (path: string) => {
            if (path !== 'fileSystem.selectDirectory' && path !== 'fileSystem.selectFile') throw new Error(`Unexpected IPC ${path}`);
            return {json: answers.shift() ?? null};
        }};
    });
    await page.setViewportSize({width: 1280, height: 860});
    await page.goto('https://deeplabcut-import.test/');
    const bundle = await build({stdin: {contents: `
        import React from 'react'; import {createRoot} from 'react-dom/client'; import {Provider} from 'react-redux';
        import './src/index.css'; import {store} from './src/store/store'; import {useAppSelector} from './src/store/hooks';
        import {serverStateReceived, wsConnectionChanged} from './src/store/slices/connection/connection-slice';
        import TrackingDownloadsWindow from './src/components/tracking-downloads/TrackingDownloadsWindow';
        import {openTrackingDownloads} from './src/components/tracking-downloads/open-tracking-downloads';
        import MocapDetectorSettings from './src/components/mocap-setup/mocap-detector-settings';
        store.dispatch(wsConnectionChanged(true));
        store.dispatch(serverStateReceived({server_pid: 1, state: {camera_groups: {}, realtime_pipelines: []}, tracking_pipelines: ${JSON.stringify([PERSON, OFFER])}}));
        window.config = () => store.getState().mocap.config;
        window.openDownloads = () => openTrackingDownloads();
        createRoot(document.getElementById('root')).render(<Provider store={store}>
            <main className="settings-layout" style={{width: 760, padding: 24}}><MocapDetectorSettings/></main><TrackingDownloadsWindow/></Provider>);
    `, resolveDir: resolve('.'), loader: 'tsx'}, bundle: true, write: false, outdir: 'deeplabcut-import-bundle', format: 'esm',
        loader: {'.yaml': 'text', '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl'},
        external: ['/images/*', '../images/*', '/fonts/*'], alias: {'@': resolve('src')}});
    for (const output of bundle.outputFiles) await (output.path.endsWith('.css') ? page.addStyleTag({content: output.text}) : page.addScriptTag({content: output.text, type: 'module'}));
    return server;
}

test('a user gets the converter, imports a DeepLabCut project and finds its pipeline in the list', async ({page}, info) => {
    test.setTimeout(60000);
    const server = await open(page);
    await page.evaluate(() => (window as any).openDownloads());
    await page.getByRole('button', {name: 'Convert your own model…'}).click();
    await page.getByRole('button', {name: 'Import DeepLabCut project…'}).click();
    const dialog = page.getByRole('dialog', {name: 'Import DeepLabCut project'});
    await expect(dialog.getByText('a download of 350 MB')).toBeVisible();
    await page.screenshot({path: info.outputPath('converter.png')});
    await dialog.getByRole('button', {name: 'Download'}).click();
    await expect(dialog.getByText('Installing…')).toBeVisible();

    const pick = async (folder: string) => {
        await page.evaluate(value => (window as any).pickerAnswers.push(value), folder);
        await dialog.locator('.setting-path-button').click();
    };
    await pick('C:/lab');
    await expect(dialog.getByRole('alert')).toHaveText('This folder has no config.yaml, so it is not a DeepLabCut project.');
    await pick(FOLDER);
    const start = dialog.getByRole('button', {name: 'Import', exact: true});
    await expect(dialog.getByRole('textbox', {name: 'Pipeline name'})).toHaveValue('openfield');
    await expect(start).toBeDisabled();
    await dialog.getByRole('textbox', {name: 'Pipeline name'}).fill('My mouse');
    await dialog.getByRole('combobox', {name: 'Training run'}).selectOption('shuffle2');
    await dialog.getByRole('combobox', {name: 'Picture size'}).selectOption('640x480');
    await page.screenshot({path: info.outputPath('project.png')});
    await start.click();
    await expect(dialog.getByText('Converting…')).toBeVisible();
    await page.screenshot({path: info.outputPath('converting.png')});
    await expect(dialog).toHaveCount(0);
    expect(server.imports).toEqual([{folder: FOLDER, name: 'My mouse', run: 'shuffle2', size: [640, 480], replace: false}]);
    const details = page.getByRole('complementary', {name: 'Details of My mouse'});
    await expect(details).toContainText('You imported this model yourself. Check its license before you share it.');
    await page.screenshot({path: info.outputPath('imported.png')});

    // A second import with this name asks first.
    await page.getByRole('button', {name: 'Convert your own model…'}).click();
    await page.getByRole('button', {name: 'Import DeepLabCut project…'}).click();
    await pick(FOLDER);
    await dialog.getByRole('textbox', {name: 'Pipeline name'}).fill('my Mouse');
    await dialog.getByRole('combobox', {name: 'Training run'}).selectOption('shuffle1');
    await dialog.getByRole('combobox', {name: 'Picture size'}).selectOption('320x240');
    await start.click();
    await expect(dialog.getByRole('alert')).toHaveText(TAKEN);
    const replace = dialog.getByRole('button', {name: 'Replace and import'}), name = dialog.getByRole('textbox', {name: 'Pipeline name'});
    await name.fill('Rat');
    await expect(start).toBeVisible();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await name.fill('my Mouse');
    await page.screenshot({path: info.outputPath('taken.png')});
    await replace.click();
    await expect(dialog.getByText('Converting…')).toBeVisible();
    await expect(dialog).toHaveCount(0);
    expect(server.imports.at(-1)).toMatchObject({name: 'my Mouse', replace: true});
});

test('a pipeline of a DeepLabCut project shows its 3D and shape settings in the place of the board', async ({page}, info) => {
    await open(page);
    const config = () => page.evaluate(() => (window as any).config());
    await expect(page.getByText('Detect and reconstruct Charuco board')).toBeVisible();
    const menu = page.getByRole('button', {name: /^Pipeline: /});
    await menu.click();
    await page.getByRole('option', {name: /My mouse/}).click();
    await expect(page.getByText('Detect and reconstruct Charuco board')).toHaveCount(0);
    expect(await config()).toMatchObject({detectorType: 'dlc', trackingPipeline: {pipeline: MOUSE.key, confidence_threshold: 0.4}});
    await page.getByRole('switch', {name: 'Reconstruct 3D from calibrated cameras'}).click();
    await page.evaluate(() => (window as any).pickerAnswers.push('C:/lab/shape.json'));
    await page.getByRole('button', {name: 'Choose geometry…'}).click();
    await expect(page.getByRole('button', {name: 'shape.json'})).toBeVisible();
    expect(await config()).toMatchObject({dlcTriangulationEnabled: true, dlcGeometryPath: 'C:/lab/shape.json'});
    await page.screenshot({path: info.outputPath('settings.png')});
    await menu.click();
    await page.getByRole('option', {name: /Whole body/}).click();
    await expect(page.getByText('Detect and reconstruct Charuco board')).toBeVisible();
    expect(await config()).toMatchObject({detectorType: 'rtmpose', trackingPipeline: {confidence_threshold: 0.5}});
});
