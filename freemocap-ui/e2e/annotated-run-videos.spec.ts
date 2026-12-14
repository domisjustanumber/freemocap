// "Annotated" plays the files of the chosen run (ADR-G859). The owner agreed (Q190): ""Annotated" shows the files of
// the chosen run".
// - The chosen run is the run that the viewport shows ("Result" of the viewport, `selectRun` of
//   `RecordingPlaybackProvider`). It starts at the `selected_run_id` of the manifest.
// - The bundle gives the annotated videos of each run in `videos.annotated_runs`, by run id. Run 0 writes them in
//   `annotated_videos/`, run N in `annotated_videos/run-<N>/` (`run_output_path`, ADR-JN12).
// - On "Annotated", the tiles show only the set of the chosen run. A run with no annotated videos shows the line
//   "Run N has no annotated videos." and no tile; it never shows the files of another run.
// - The switch offers "Annotated" when one run has a valid set.
import {test, expect, type Page} from './fixtures/network-guard';
import {build} from 'esbuild';
import path from 'node:path';

test.use({channel: process.env.PLAYWRIGHT_CHANNEL});

const SERVER = 'http://localhost:53117';
const timeline = (camera: string) => ({sensor_group: 'cameras', source: camera, frame_numbers: [0, 1, 2], timestamps_s: [0, 0.04, 0.07]});
const files = {
    raw: ['take.cam0.mkv', 'take.cam1.mkv'],
    0: ['take.cam0.annotated.mkv', 'take.cam1.annotated.mkv'],
    1: [] as string[],
    2: ['take.cam0.annotated.run-2.mkv', 'take.cam1.annotated.run-2.mkv'],
};
const set = (names: string[], query: string) => ({available: names.length > 0, valid: names.length > 0, video_count: names.length,
    videos: names.map(name => ({video_id: name, filename: name, size_bytes: 1, stream_url: `/freemocap/recordings/take/videos/${name}?${query}`}))});
const run = (run_id: number) => ({model_sources: {}, run_id, models: [], channels: [], static_channels: [], timelines: [], media: []});
const BUNDLE = {
    recording_id: 'take', errors: [], recording_fps: 30, total_frames: 3, duration_seconds: 0.1,
    calibration: null, tracker_schema: null, status_summary: null,
    manifest: {recording_id: 'take', revision: 'r1', selected_run_id: 0, runs: [run(0), run(1), run(2)]},
    media: [
        ...files.raw.map((name, index) => ({video_source: 'synchronized', video_filename: name, nominal_fps: 30, timeline: timeline(`cam${index}`)})),
        ...[...files[0], ...files[2]].map(name => ({video_source: 'annotated', video_filename: name, nominal_fps: 30, timeline: timeline(name.slice(5, 9))})),
    ],
    videos: {preferred_source: 'synchronized', sources: {synchronized: set(files.raw, 'source=synchronized'), annotated: set(files[0], 'source=annotated')},
        annotated_runs: {0: set(files[0], 'source=annotated'), 1: set(files[1], 'source=annotated&run_id=1'), 2: set(files[2], 'source=annotated&run_id=2')}},
};

async function mountPlayback(page: Page): Promise<string[]> {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({width: 1280, height: 720});
    // No request reaches a real server: the bundle gets the fake answer, each other request gets no content.
    await page.route(`${SERVER}/**`, route => new URL(route.request().url()).pathname.endsWith('/playback/bundle')
        ? route.fulfill({json: BUNDLE}) : route.fulfill({status: 204}));
    await page.route(`${SERVER}/`, route => route.fulfill({contentType: 'text/html', body: '<main id="root" style="height:720px;display:flex"></main>'}));
    await page.goto(`${SERVER}/`);
    const bundle = await build({
        stdin: {resolveDir: path.resolve('.'), loader: 'tsx', contents: `
            import './src/styles/App.css';
            import React from 'react';
            import {createRoot} from 'react-dom/client';
            import {Provider} from 'react-redux';
            import {store} from './src/store/store';
            import {activeRecordingSet} from './src/store/slices/active-recording/active-recording-slice';
            import {PlaybackProvider} from './src/components/playback/PlaybackContext';
            import Session from './src/components/playback/RecordingPlaybackSession';
            store.dispatch(activeRecordingSet({recordingName: 'take', baseDirectory: 'C:/recordings', origin: 'browsed'}));
            createRoot(document.getElementById('root')!).render(<Provider store={store}><PlaybackProvider><Session/></PlaybackProvider></Provider>);
        `},
        external: ['/images/*', '../images/*'],
        bundle: true, write: false, outdir: 'annotated-run-test', format: 'esm',
        alias: {'@': path.resolve('src')}, loader: {'.yaml': 'text', '.webp': 'dataurl', '.svg': 'dataurl', '.png': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl', '.ttf': 'dataurl'},
        plugins: [{name: 'external-boundaries', setup(builder) {
            builder.onResolve({filter: /^@\/services$/}, () => ({path: 'services', namespace: 'mock'}));
            builder.onResolve({filter: /ServerContextProvider$/}, () => ({path: 'server', namespace: 'mock'}));
            // The 3D viewport is out of scope: only its "Result" choice, which picks the run that the viewport shows.
            builder.onResolve({filter: /viewport3d\/ThreeJsCanvas$/}, () => ({path: 'canvas', namespace: 'mock'}));
            builder.onLoad({filter: /.*/, namespace: 'mock'}, args => ({loader: 'tsx', resolveDir: path.resolve('.'), contents:
                args.path === 'services' ? `export const useElectronIPC=()=>({api:null,isElectron:false}); export const useServer=()=>({connectedCameraIds:[],isConnected:true,isFailed:false}); export const serverUrls={getHttpUrl:()=> '${SERVER}'};` :
                args.path === 'server' ? `export const useServer=()=>({connectedCameraIds:[],isConnected:true,isFailed:false});` :
                `import React, {useContext} from 'react'; import {RecordingSelectionContext} from '@/components/viewport3d/RecordingSelectionContext';
                export function ThreeJsCanvas() {
                    const recording = useContext(RecordingSelectionContext);
                    return <label>Result <select value={recording?.runId ?? ''} onChange={event => recording?.selectRun(Number(event.target.value))}>
                        {recording?.runIds.map(id => <option key={id} value={id}>Run {id}</option>)}</select></label>;
                }`,
            }));
        }}],
    });
    for (const file of bundle.outputFiles) {
        if (file.path.endsWith('.css')) await page.addStyleTag({content: file.text});
        else await page.addScriptTag({content: file.text, type: 'module'});
    }
    return errors;
}

const tiles = (page: Page) => page.locator('.video-feed-tile [title]').evaluateAll(nodes => nodes.map(node => node.getAttribute('title')));

test('"Annotated" shows only the files of the chosen run, and a run with none shows an empty state (Q190)', async ({page}) => {
    const errors = await mountPlayback(page);
    const result = page.getByRole('combobox', {name: 'Result'});
    const empty = page.getByTestId('no-annotated-videos');
    await expect.poll(() => tiles(page)).toEqual(files.raw);
    await expect(result).toHaveValue('0');

    await page.getByRole('button', {name: 'Annotated', exact: true}).click();
    await expect.poll(() => tiles(page)).toEqual(files[0]);
    await page.screenshot({path: 'test-results/q190-run-0-annotated.png'});

    await result.selectOption('2');
    await expect.poll(() => tiles(page)).toEqual(files[2]);
    await expect(empty).toHaveCount(0);
    await page.screenshot({path: 'test-results/q190-run-2-annotated.png'});

    await result.selectOption('1');
    await expect(empty).toHaveText('Run 1 has no annotated videos.');
    await expect.poll(() => tiles(page)).toEqual([]);
    await page.screenshot({path: 'test-results/q190-run-1-annotated.png'});

    // The switch stays, so "Raw" is one click away; the raw videos do not depend on the run.
    await page.getByRole('button', {name: 'Raw', exact: true}).click();
    await expect.poll(() => tiles(page)).toEqual(files.raw);
    await expect(empty).toHaveCount(0);
    await result.selectOption('0');
    await page.getByRole('button', {name: 'Annotated', exact: true}).click();
    await expect.poll(() => tiles(page)).toEqual(files[0]);
    expect(errors).toEqual([]);
});
