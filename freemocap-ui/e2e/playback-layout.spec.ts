// The layout of the playback page with the posthoc progress card (camera runs of 2026-12-14):
// - The progress card stands above the playback controls. It does not cover the timeline or the transport buttons.
// - In the head of a pipeline card, the pipeline name and the status text do not touch: the name ends in an ellipsis.
// - The timing notice of the playback ("Recording Playback Timing Issue") is in the flow above the controls. It does not
//   cover a camera tile.
// Each check runs at the minimum window size of the app (800x600, `window-manager.ts`) and at a large size.
import {test, expect, type Page} from './fixtures/network-guard';
import {buildOnce} from './fixtures/bundle-once';
import path from 'node:path';

const SERVER = 'http://localhost:53117';
const CAMERAS = ['take.cam0.mkv', 'take.cam1.mkv', 'take.cam2.mkv'];
const timeline = (camera: string) => ({sensor_group: 'cameras', source: camera, frame_numbers: [0, 1, 2], timestamps_s: [0, 0.04, 0.07]});
const BUNDLE = {
    recording_id: 'take', errors: [], recording_fps: 30, total_frames: 3, duration_seconds: 0.1,
    calibration: null, tracker_schema: null, status_summary: null, manifest: null,
    media: CAMERAS.map((name, index) => ({video_source: 'synchronized', video_filename: name, nominal_fps: 30, timeline: timeline(`cam${index}`)})),
    videos: {preferred_source: 'synchronized', annotated_runs: {}, sources: {synchronized: {available: true, valid: true, video_count: CAMERAS.length,
        videos: CAMERAS.map(name => ({video_id: name, filename: name, size_bytes: 1, stream_url: `/freemocap/recordings/take/videos/${name}`}))}}},
};
const TASK = {task_id: 'mocap:2026-12-14_18-47-29_GMT-5', task_type: 'mocap', revision: 1, status: 'complete',
    recording: {base_directory: 'C:/recordings', recording_name: 'take', full_path: 'C:/recordings/take'},
    progress: {phase: 'complete', progress_fraction: 1, detail: 'Finished'}, cameras: [],
    created_at: '2026-12-14T00:00:00Z', updated_at: '2026-12-14T00:01:00Z'};

async function mountPlayback(page: Page, width: number, height: number): Promise<string[]> {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({width, height});
    // No request reaches a real server: the bundle gets the fake answer, each other request gets no content.
    await page.route(`${SERVER}/**`, route => new URL(route.request().url()).pathname.endsWith('/playback/bundle')
        ? route.fulfill({json: BUNDLE}) : route.fulfill({status: 204}));
    await page.route(`${SERVER}/`, route => route.fulfill({contentType: 'text/html', body: '<main id="root" style="height:100vh;display:flex"></main>'}));
    await page.goto(`${SERVER}/`);
    const bundle = await buildOnce({
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import './src/styles/App.css';
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import {MemoryRouter} from 'react-router-dom';
            import {store} from './src/store/store';
            import {activeRecordingSet} from './src/store/slices/active-recording/active-recording-slice';
            import {taskSnapshotReceived, pipelineSnackbarShown} from './src/store/slices/pipelines/pipelines-slice';
            import {PlaybackProvider} from './src/components/playback/PlaybackContext';
            import Session from './src/components/playback/RecordingPlaybackSession';
            import Card from './src/components/pipeline-progress/PipelineProgressSnackbar';
            store.dispatch(activeRecordingSet({recordingName: 'take', baseDirectory: 'C:/recordings', origin: 'browsed'}));
            store.dispatch(taskSnapshotReceived({server_instance_id: '10000000-0000-4000-8000-000000000000', revision: 1,
                recording_owners: [], tasks: [${JSON.stringify(TASK)}]}));
            store.dispatch(pipelineSnackbarShown());
            createRoot(document.getElementById('root')!).render(<Provider store={store}><MemoryRouter><PlaybackProvider>
                <Session/><Card/>
            </PlaybackProvider></MemoryRouter></Provider>);
        `},
        external: ['/images/*', '../images/*', '../assets/icons/import-icon.svg'],
        bundle: true, write: false, outdir: 'playback-layout-test', format: 'esm',
        alias: {'@': path.resolve('src')}, loader: {'.yaml': 'text', '.webp': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl'},
        plugins: [{name: 'external-boundaries', setup(builder) {
            builder.onResolve({filter: /^@\/services$/}, () => ({path: 'services', namespace: 'mock'}));
            builder.onResolve({filter: /ServerContextProvider$/}, () => ({path: 'server', namespace: 'mock'}));
            builder.onResolve({filter: /viewport3d\/ThreeJsCanvas$/}, () => ({path: 'canvas', namespace: 'mock'}));
            builder.onLoad({filter: /.*/, namespace: 'mock'}, args => ({loader: 'tsx', resolveDir: path.resolve('.'), contents:
                args.path === 'services' ? `export const useElectronIPC=()=>({api:null,isElectron:false}); export const useServer=()=>({connectedCameraIds:[],isConnected:true,isFailed:false}); export const serverUrls={getHttpUrl:()=> '${SERVER}'};` :
                args.path === 'server' ? `export const useServer=()=>({connectedCameraIds:[],isConnected:true,isFailed:false});` :
                `export function ThreeJsCanvas() {return null;}`,
            }));
        }}],
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    return errors;
}

type Box = {x: number; y: number; width: number; height: number};
const overlaps = (a: Box, b: Box): boolean =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

for (const [width, height] of [[800, 600], [1920, 1080]]) {
    test(`the progress card and the timing notice cover no control and no tile at ${width}x${height}`, async ({page}) => {
        const errors = await mountPlayback(page, width, height);
        const tiles = page.locator('.video-feed-tile');
        await expect(tiles).toHaveCount(CAMERAS.length);
        const controls = page.locator('.playback-controls');
        const card = page.locator('.snackbar-main-container-modal');
        const notice = page.getByRole('alert').filter({hasText: 'Recording Playback Timing Issue'});
        await expect(card).toContainText('Complete 100%');
        if (process.env.LAYOUT_SHOTS) await page.screenshot({path: path.join(process.env.LAYOUT_SHOTS, `playback-${width}x${height}.png`)});
        await expect(notice).toBeVisible();

        const cardBox = (await card.boundingBox())!;
        expect(overlaps(cardBox, (await controls.boundingBox())!), 'the card covers the playback controls').toBe(false);
        expect(cardBox.y, 'the card stays in the window').toBeGreaterThanOrEqual(0);
        const noticeBox = (await notice.boundingBox())!;
        for (const tile of await tiles.all()) expect(overlaps(noticeBox, (await tile.boundingBox())!), 'the notice covers a tile').toBe(false);

        // The pipeline name and the status text of the card head do not touch, and the name ends in an ellipsis.
        const name = card.locator('p', {hasText: 'Pipeline:'});
        const status = card.getByText('Complete 100%', {exact: true});
        const [nameBox, statusBox] = [(await name.boundingBox())!, (await status.boundingBox())!];
        expect(statusBox.x - (nameBox.x + nameBox.width), 'a gap between the name and the status').toBeGreaterThanOrEqual(4);
        expect(await name.evaluate(node => {const style = getComputedStyle(node); return [style.display, style.textOverflow];})).toEqual(['block', 'ellipsis']);

        // The dismissed notice stays closed, and the warning button opens it again in the same place.
        await notice.getByRole('button', {name: 'Dismiss'}).click();
        await expect(notice).toHaveCount(0);
        await page.locator('.playback-controls-group-info-settings .warning-icon').click();
        await expect(notice).toBeVisible();
        expect(errors).toEqual([]);
    });
}
