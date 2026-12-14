// Auto Process Mocap after a recording with no calibration (owner, Q337, 2026-12-14) (ADR-YM2H):
// - After a stop, the app sends its normal Process request for the recording that ended. The server refuses it with the
//   code `calibration_missing`. Nothing is processed, and the app asks the person. There is no red banner.
// - The dialog waits until "Recording Complete!" is closed. It shows one recording at a time.
// - "Not now", Escape and the close icon process nothing. "Process 2D only" sends `stopStage` `observations` for the
//   recording of the question, also when another recording is active. "Set up calibration" opens the calibration set-up
//   of the side panel and processes nothing.
// - The server accepts the request of a recording with a calibration. Then there is no dialog.
import {test, expect} from './fixtures/network-guard';
import {resolve} from 'node:path';

const STATS = {median: 1, mean: 1, std: 0, min: 1, max: 1};
const TEXT = '3D processing needs a calibration. You can process 2D only now, or calibrate first to get 3D as well.';

test('a recording without a calibration asks before anything is processed', async ({page}) => {
    test.setTimeout(120000);
    const {createServer} = await import('vite');
    const react = (await import('@vitejs/plugin-react')).default;
    // Its own cache: two servers that write one cache at the same time fail on Windows.
    const server = await createServer({configFile: false, root: resolve('.'), logLevel: 'error', cacheDir: test.info().outputPath('vite'),
        resolve: {alias: {'@': resolve('src')}}, plugins: [react()],
        server: {host: '127.0.0.1', port: 0, hmr: false, watch: null}});
    await server.listen();
    try {
        const sent: {recording: string; config: Record<string, unknown>}[] = [];
        let take = 0;
        let calibrated = false;
        const headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*'};
        await page.route(/:53117\//, route => {
            const {pathname} = new URL(route.request().url());
            if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
            if (pathname.endsWith('/record/stop')) {
                const name = `take-${++take}`;
                return route.fulfill({headers, json: [{base_directory: 'C:/recordings', recording_name: name, full_path: `C:/recordings/${name}`,
                    recording_path: `C:/recordings/${name}`, number_of_cameras: 2, number_of_frames: 9, total_duration_sec: 1, mean_framerate: 9,
                    mean_inter_camera_sync_ms: 1, framerate_stats: STATS, frame_duration_stats: STATS, inter_camera_grab_range_ms_stats: STATS}]});
            }
            if (pathname.endsWith('/processing')) {
                const {config} = route.request().postDataJSON();
                sent.push({recording: pathname.split('/').at(-2)!, config});
                return calibrated || config.stopStage === 'observations'
                    ? route.fulfill({status: 202, headers, json: {task_id: `mocap:${sent.length}`, recording_id: `take-${take}`}})
                    : route.fulfill({status: 400, headers, json: {detail: {code: 'calibration_missing', message: 'The words of the server.'}}});
            }
            return route.abort();
        });
        await page.routeWebSocket(/:53117\//, socket => socket.close());
        await page.setViewportSize({width: 1600, height: 900});
        await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
        await page.goto(server.resolvedUrls!.local[0]);
        await expect(page.getByRole('button', {name: 'Real-time processing', exact: true})).toBeVisible({timeout: 60000});

        const dialog = page.getByRole('dialog', {name: 'This recording has no calibration'});
        const button = (name: string) => dialog.getByRole('button', {name, exact: true});
        const complete = page.getByText('Recording Complete!');
        /** One recording from its start to its end. `dispatchEvent` also reaches the button below an open dialog. */
        const record = async () => {
            const before = sent.length;
            await page.evaluate(async () => {
                const {store} = await import('/src/store/store.ts' as string);
                const {serverStateReceived, wsConnectionChanged} = await import('/src/store/slices/connection/connection-slice.ts' as string);
                store.dispatch(wsConnectionChanged(true));
                store.dispatch(serverStateReceived({server_pid: 1, state: {realtime_pipelines: [],
                    camera_groups: {g: {id: 'g', recording_in_progress: true, configs: {}, cameras: {}}}}}));
            });
            await page.getByRole('button', {name: /stop recording/i}).dispatchEvent('click');
            await expect.poll(() => sent.length).toBe(before + 1);
            await expect(complete).toBeVisible();
            await expect.poll(() => page.evaluate(async () =>
                (await import('/src/store/store.ts' as string)).store.getState().mocap.isLoading)).toBe(calibrated);
            await expect(dialog).toHaveCount(0);
            await page.getByRole('button', {name: 'Close', exact: true}).last().click();
            await expect(complete).toHaveCount(0);
        };

        await record();
        await expect(dialog).toContainText(TEXT);
        expect(sent).toHaveLength(1);
        expect(sent[0]).toMatchObject({recording: 'take-1', config: {calibrationTomlPath: null}});
        expect(sent[0].config.stopStage).toBeUndefined();
        await expect(page.getByRole('alert').filter({hasText: 'Motion capture'})).toHaveCount(0);
        if (process.env.PICTURE) await page.screenshot({path: process.env.PICTURE});
        await button('Not now').click();
        await expect(dialog).toHaveCount(0);
        for (const close of [() => page.keyboard.press('Escape'), () => button('Close This recording has no calibration').click()]) {
            await record();
            await expect(dialog).toBeVisible();
            await close();
            await expect(dialog).toHaveCount(0);
        }
        expect(sent).toHaveLength(3);

        // take-5 ends while the question of take-4 is open, and it is then the active recording.
        await record();
        await record();
        await expect(dialog).toHaveCount(1);
        await expect(dialog).toContainText('take-4');
        await button('Process 2D only').click();
        await expect.poll(() => sent.length).toBe(6);
        expect(sent[5]).toMatchObject({recording: 'take-4', config: {startStage: 'observations', stopStage: 'observations'}});
        await expect(dialog).toHaveCount(1);
        await expect(dialog).toContainText('take-5');
        await page.evaluate(() => {location.hash = '#/playback';});
        await button('Set up calibration').click();
        await expect(dialog).toHaveCount(0);
        await expect(page).toHaveURL(/#\/streaming$/);
        await expect(page.getByRole('button', {name: 'Record calibration videos'})).toBeVisible();

        calibrated = true;
        await record();
        await expect(dialog).toHaveCount(0);
        expect(sent.map(request => request.recording)).toEqual(['take-1', 'take-2', 'take-3', 'take-4', 'take-5', 'take-4', 'take-6']);
    } finally {
        await server.close();
    }
});
