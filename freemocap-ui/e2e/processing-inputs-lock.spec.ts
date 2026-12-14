// The processing inputs lock while the take is in use (ADR-M90X):
// - The take is in use while the latest task snapshot of the server lists it in `recording_owners`
//   (`selectRecordingHeld` of `src/store/slices/pipelines/pipelines-slice.ts`). A posthoc run or a calibration of the
//   take holds it from its registration to its release. The run that this window started also locks the inputs
//   while the server reports it `queued` or `running`.
// - The processing inputs are the inputs of the Mocap processing window (`mode="playback"`) that the Process request
//   reads: "Start from", "Save results", each stage switch, the Blender and Exports switches (in the outline, the list
//   and the graph), and the settings of each section in the list and in the graph.
// - Locked: each switch and drop-down is disabled; the settings of each section are a disabled `fieldset`, `inert`, and
//   dimmed by colour and not by opacity (class `is-disabled`, ADR-TCW5), so each control in it has its own disabled
//   look (owner, Q333) (ADR-0V1T); "Process Mocap" is disabled and has no teal ring; the line "The recording is in use by a run. Its processing settings unlock
//   when the run ends." shows in the head of the window. The window, its view switch, its outline links and its fold-outs
//   stay usable. The context `ProcessingInputsLocked` of `processing-run-controls.tsx` carries the lock.
// - The inputs unlock at once when a snapshot no longer lists the take, also when the first snapshot of a restarted
//   server does not list it. A refused request of the client (for example a 409 `recording_busy` answer to Process)
//   never locks them. The window shows the refusal once, below its head, with a dismiss (owner, Q334). No page error
//   stays unhandled.
// - The realtime settings (`mode="recording"`) do not lock.
// The owner agreed (Q179): "ticks of the shown run are read-only until "New draft"" (ADR-6FB5). The window shows the run
// that it started from the first snapshot that reports it. The inputs stay locked while that run is shown, also when it is
// finished, with no line "in use". While a finished run is shown, the tooltip of "Process Mocap" reads "This window
// shows a finished run. Click "New draft" to change the settings and process again." "New draft" returns to the draft,
// and the ticks of the draft change again. The window does not lock while it waits for the first report of its run.
// "Export recording" of the Blender section (owner, Q338) (ADR-8WAZ): it is disabled while the stage inventory of the server has
// `has_3d_data` false, with the visible reason "Needs 3D data: process the recording with a calibration first". The
// server refuses such an export at once with the same words.
import {test, expect, type Page} from './fixtures/network-guard';
import {build} from 'esbuild';
import path from 'node:path';

test.use({channel: process.env.PLAYWRIGHT_CHANNEL});

const SERVER = 'http://localhost:53117';
const TAKE = {base_directory: 'C:/recordings', recording_name: 'take', full_path: 'C:/recordings/take'};
const FIRST = '10000000-0000-4000-8000-000000000001';
const RESTARTED = '10000000-0000-4000-8000-000000000002';

const REFUSED = {status: 409, json: {detail: {code: 'recording_busy', owner: {task_id: 'mocap:old', recording: TAKE}}}};

async function mountWindow(page: Page, processAnswer: {status?: number; json: unknown} = REFUSED, has3dData = false): Promise<string[]> {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({width: 1280, height: 720});
    // No request reaches a real server: each one gets a fake answer.
    await page.route(`${SERVER}/**`, route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/onnx/execution_providers')) return route.fulfill({json: {providers: [{key: 'cpu', label: 'CPU',
            description: 'Runs on the processor.', usable: true, install_hint: null, uses_gpu: false, devices: []}],
        detector_takes_execution_provider: {rtmpose: true, mediapipe: false}}});
        if (url.pathname.endsWith('/stages')) return route.fulfill({json: {selected_run_id: 0, has_3d_data: has3dData, runs: [{run_id: 0, groups: [{sensor_group: 'cameras',
            stages: {observations: true, triangulation: false, filtering: false, scale_fit: false, reconstruction: false}}]}]}});
        if (url.pathname.endsWith('/blender/detect')) return route.fulfill({json: {found: true, blender_exe_path: 'C:/Blender/blender.exe'}});
        if (url.pathname.endsWith('/processing/plan')) return route.fulfill({json: {plan: null, errors: []}});
        if (url.pathname.endsWith('/processing')) return route.fulfill(processAnswer);
        return route.fulfill({status: 204});
    });
    await page.route(`${SERVER}/`, route => route.fulfill({contentType: 'text/html', body: '<main id="root"></main>'}));
    await page.goto(`${SERVER}/`);
    const bundle = await build({
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import './src/styles/App.css';
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import {MemoryRouter} from 'react-router-dom';
            import {store} from './src/store/store';
            import {wsConnectionChanged, serverDisconnected} from './src/store/slices/connection/connection-slice';
            import {activeRecordingSet} from './src/store/slices/active-recording/active-recording-slice';
            import {taskSnapshotReceived} from './src/store/slices/pipelines';
            import Modal from './src/components/mocap-setup/mocap-setup-modal';
            import fixture from './src/components/processing-graph/fixtures/plan-to-triangulation.json';
            store.dispatch(wsConnectionChanged(true));
            store.dispatch(activeRecordingSet({recordingName: 'take', baseDirectory: 'C:/recordings', origin: 'browsed'}));
            Object.assign(window, {
                owners: (server, revision, owners) => store.dispatch(taskSnapshotReceived({server_instance_id: server, revision,
                    recording_owners: owners.map(recording => ({task_id: 'mocap:1', recording})), tasks: []})),
                disconnect: () => store.dispatch(serverDisconnected()),
                // The server reports the run that the window started, with its plan and one operation for each node.
                run: (server, revision, status) => store.dispatch(taskSnapshotReceived({server_instance_id: server, revision,
                    recording_owners: [], tasks: [{task_id: 'mocap:9', task_type: 'mocap', revision: 1, status,
                        recording: ${JSON.stringify(TAKE)}, progress: {phase: status, progress_fraction: null, detail: ''}, cameras: [],
                        plan: fixture.plan, timing: null, created_at: '2026-12-09T00:00:00Z', updated_at: '2026-12-09T00:00:00Z',
                        operations: fixture.plan.topological_order.map(id => ({operation_id: id, label: id, status: status === 'complete' ? 'complete' : 'waiting',
                            progress_fraction: null, detail: '', completed: null, total: null, unit: null, items: [], elapsed_seconds: null,
                            seconds_per_motion_frame: null}))}]})),
            });
            createRoot(document.getElementById('root')!).render(<Provider store={store}><MemoryRouter>
                <Modal mode="playback"/>
            </MemoryRouter></Provider>);
        `},
        external: ['/images/*', '../images/*', '../assets/icons/import-icon.svg'],
        bundle: true, write: false, outdir: 'lock-test', format: 'esm',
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

const owners = (page: Page, server: string, revision: number, held: boolean) =>
    page.evaluate(([server, revision, held, take]) => (window as never as {owners: (...args: unknown[]) => void}).owners(server, revision, held ? [take] : []),
        [server, revision, held, TAKE] as const);

const run = (page: Page, server: string, revision: number, status: 'running' | 'complete') =>
    page.evaluate(([server, revision, status]) => (window as never as {run: (...args: unknown[]) => void}).run(server, revision, status),
        [server, revision, status] as const);

/** Every processing input of the window is locked, or every one is free. `inUse`: the line of the take in use shows. */
async function expectLocked(page: Page, locked: boolean, inUse = locked): Promise<void> {
    const dialog = page.getByRole('dialog', {name: 'Mocap processing'});
    const lockLine = dialog.getByRole('status').filter({hasText: 'Its processing settings unlock when the run ends.'});
    await expect(lockLine).toHaveCount(inUse ? 1 : 0);
    const startFrom = dialog.getByRole('combobox', {name: 'Starting data'});
    const saveResults = dialog.getByRole('combobox', {name: 'Save results'});
    for (const select of [startFrom, saveResults]) {
        if (locked) await expect(select).toBeDisabled(); else await expect(select).toBeEnabled();
    }
    const outline = dialog.getByRole('navigation', {name: 'Mocap processing sections'});
    const stageSwitch = outline.getByRole('checkbox', {name: 'Triangulation'});
    if (locked) await expect(stageSwitch).toBeDisabled(); else await expect(stageSwitch).toBeEnabled();
    const process = dialog.getByRole('button', {name: /Process Mocap|Processing…/});
    if (locked) await expect(process).toBeDisabled(); else await expect(process).toBeEnabled();
    const ring = await process.evaluate(node => getComputedStyle(node).boxShadow);
    if (locked) expect(ring).toBe('none'); else expect(ring).not.toBe('none');
    const settings = dialog.locator('.pg-node-settings, .mp-list .settings-section-body');
    await expect(settings.first()).toBeAttached();
    expect(await settings.evaluateAll((nodes, locked) => nodes.every(node => node.hasAttribute('inert') === locked
        && node.matches(':disabled') === locked && node.classList.contains('is-disabled') === locked
        && getComputedStyle(node).opacity === '1'
        && (!locked || [...node.querySelectorAll('button, input, select')].every(control => control.matches(':disabled')))), locked)).toBe(true);
}

test('the processing inputs lock while the server lists the take as in use, and unlock at once when it does not', async ({page}) => {
    const errors = await mountWindow(page);
    await owners(page, FIRST, 1, false);
    await expectLocked(page, false);

    await owners(page, FIRST, 2, true);
    await expectLocked(page, true);
    await page.getByRole('group', {name: 'View', exact: true}).getByRole('button', {name: 'List', exact: true}).click();
    await expectLocked(page, true);

    await owners(page, FIRST, 3, false);
    await expectLocked(page, false);
    await page.getByRole('group', {name: 'View', exact: true}).getByRole('button', {name: 'Graph', exact: true}).click();
    await expectLocked(page, false);
    expect(errors).toEqual([]);
});

test('a server restart unlocks the inputs through its first snapshot, and the new server can lock them again', async ({page}) => {
    const errors = await mountWindow(page);
    await owners(page, FIRST, 5, true);
    await expectLocked(page, true);
    await page.evaluate(() => (window as never as {disconnect: () => void}).disconnect());
    await owners(page, RESTARTED, 0, false);
    await expectLocked(page, false);
    await owners(page, RESTARTED, 1, true);
    await expectLocked(page, true);
    expect(errors).toEqual([]);
});

test('a refused process request shows once, with no unhandled error, and does not lock the inputs', async ({page}) => {
    const errors = await mountWindow(page);
    await owners(page, FIRST, 1, false);
    await expectLocked(page, false);
    const dialog = page.getByRole('dialog', {name: 'Mocap processing'});
    await dialog.getByRole('button', {name: 'Process Mocap'}).click();
    const refusal = dialog.getByRole('alert').filter({hasText: 'The recording is in use by a run.'});
    await expect(refusal).toHaveCount(1);
    await expect(refusal).toHaveText('The recording is in use by a run.'); // no HTTP status before the words
    await expectLocked(page, false);
    await page.getByRole('group', {name: 'View', exact: true}).getByRole('button', {name: 'List', exact: true}).click();
    await expect(refusal).toBeVisible();
    await page.screenshot({path: 'test-results/q334-refused-process.png'});
    await refusal.getByRole('button', {name: 'Dismiss'}).click();
    await expect(refusal).toHaveCount(0);
    expect(errors).toEqual([]);
});

for (const has3dData of [false, true]) test(`"Export recording" is ${has3dData ? 'free when' : 'disabled with its reason while'} the server reports ${has3dData ? '' : 'no '}3D data for the run (Q338)`, async ({page}) => {
    const errors = await mountWindow(page, REFUSED, has3dData);
    await owners(page, FIRST, 1, false);
    await page.getByRole('group', {name: 'View', exact: true}).getByRole('button', {name: 'List', exact: true}).click();
    const group = page.getByRole('dialog', {name: 'Mocap processing'}).getByRole('group', {name: 'Export to Blender'});
    const button = group.getByRole('button', {name: 'Export recording'});
    const reason = page.locator('p.settings-note', {hasText: 'Needs 3D data: process the recording with a calibration first'});
    if (has3dData) {
        await expect(button).toBeEnabled();
        await expect(reason).toHaveCount(0);
    } else {
        await expect(button).toBeDisabled();
        await expect(reason).toBeVisible();
        await expect(group).toHaveAccessibleDescription('Needs 3D data: process the recording with a calibration first');
    }
    expect(errors).toEqual([]);
});

test('the ticks of a shown run stay read-only until "New draft", and the ticks of the draft change (Q179)', async ({page}) => {
    const errors = await mountWindow(page, {json: {task_id: 'mocap:9', recording_id: 'take'}});
    const dialog = page.getByRole('dialog', {name: 'Mocap processing'});
    const tick = dialog.getByRole('navigation', {name: 'Mocap processing sections'}).getByRole('checkbox', {name: 'Triangulation'});
    await owners(page, FIRST, 1, false);
    await expectLocked(page, false);
    await dialog.getByRole('button', {name: 'Process Mocap'}).click();
    await expect(dialog.getByRole('status').filter({hasText: 'Waiting for the server to report the run'})).toBeVisible();

    await run(page, FIRST, 2, 'running');
    // The graph of a run shows no settings; the list shows them.
    await page.getByRole('group', {name: 'View', exact: true}).getByRole('button', {name: 'List', exact: true}).click();
    await expectLocked(page, true, false);
    await expect(dialog.getByRole('button', {name: 'New draft'})).toHaveCount(0);

    await run(page, FIRST, 3, 'complete');
    await expect(dialog.getByText('Complete ·')).toBeVisible();
    await expectLocked(page, true, false);
    await expect(dialog.getByText('Click "New draft" to change the settings and process again.')).toBeAttached();
    await page.screenshot({path: 'test-results/q179-finished-run-shown.png'});
    const shown = await tick.isChecked();
    await tick.click({force: true});
    expect(await tick.isChecked()).toBe(shown);

    await dialog.getByRole('button', {name: 'New draft'}).click();
    await expectLocked(page, false);
    await expect(dialog.getByText('Draft', {exact: true})).toBeVisible();
    await tick.click();
    expect(await tick.isChecked()).toBe(!shown);
    await page.screenshot({path: 'test-results/q179-new-draft.png'});
    expect(errors).toEqual([]);
});
