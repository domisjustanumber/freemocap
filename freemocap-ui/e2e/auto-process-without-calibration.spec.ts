// Auto Process Mocap after a recording with no calibration (owner, Q337) (ADR-YM2H):
// - After a stop, the app sends its Process request with `skip3dWithoutCalibration`. It sends the request also when it
//   knows no calibration: the server looks at the file and decides.
// - With no calibration file, the server runs 2D tracking only. The plan of the task then has the flag and the
//   `stop_stage` `observations`. The app shows the neutral line "Recorded. 3D processing needs a calibration first."
//   for the active recording, and no red banner.
// - The line comes from the task snapshot only. It goes with a newer run or calibration of the recording, with another
//   active recording and with a new server.
import {test, expect} from './fixtures/network-guard';
import {resolve} from 'node:path';

const TAKE = {base_directory: 'C:/recordings', recording_name: 'take', full_path: 'C:/recordings/take'};
const STATS = {median: 1, mean: 1, std: 0, min: 1, max: 1};

test('an automatic run without a calibration shows a neutral line and no error', async ({page}) => {
    test.setTimeout(120000);
    const {createServer} = await import('vite');
    const react = (await import('@vitejs/plugin-react')).default;
    // Its own cache: two servers that write one cache at the same time fail on Windows.
    const server = await createServer({configFile: false, root: resolve('.'), logLevel: 'error', cacheDir: test.info().outputPath('vite'),
        resolve: {alias: {'@': resolve('src')}}, plugins: [react()],
        server: {host: '127.0.0.1', port: 0, hmr: false, watch: null}});
    await server.listen();
    try {
        const sent: {kind: string; config: Record<string, unknown>}[] = [];
        const headers = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*'};
        await page.route(/:53117\//, route => {
            const {pathname} = new URL(route.request().url());
            if (route.request().method() === 'OPTIONS') return route.fulfill({status: 204, headers});
            if (pathname.endsWith('/record/stop')) return route.fulfill({headers, json: [{...TAKE, recording_path: TAKE.full_path,
                number_of_cameras: 2, number_of_frames: 9, total_duration_sec: 1, mean_framerate: 9, mean_inter_camera_sync_ms: 1,
                framerate_stats: STATS, frame_duration_stats: STATS, inter_camera_grab_range_ms_stats: STATS}]});
            if (pathname.endsWith('/processing')) {
                sent.push(route.request().postDataJSON());
                return route.fulfill({status: 202, headers, json: {task_id: 'mocap:1', recording_id: 'take'}});
            }
            return route.abort();
        });
        await page.routeWebSocket(/:53117\//, socket => socket.close());
        await page.setViewportSize({width: 1600, height: 900});
        await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
        await page.goto(server.resolvedUrls!.local[0]);
        await expect(page.getByRole('button', {name: 'Real-time processing', exact: true})).toBeVisible({timeout: 60000});
        const recording = () => page.evaluate(async () => {
            const {store} = await import('/src/store/store.ts' as string);
            const {serverStateReceived, wsConnectionChanged} = await import('/src/store/slices/connection/connection-slice.ts' as string);
            store.dispatch(wsConnectionChanged(true));
            store.dispatch(serverStateReceived({server_pid: 1, state: {realtime_pipelines: [],
                camera_groups: {g: {id: 'g', recording_in_progress: true, configs: {}, cameras: {}}}}}));
        });
        const tasks = (revision: number, ...list: [string, string, Record<string, unknown> | null][]) =>
            page.evaluate(async ([revision, list, take]) => {
                const {store} = await import('/src/store/store.ts' as string);
                const {taskSnapshotReceived} = await import('/src/store/slices/pipelines/pipelines-slice.ts' as string);
                const at = '2026-12-14T10:00:00Z';
                store.dispatch(taskSnapshotReceived({server_instance_id: '10000000-0000-4000-8000-000000000001', revision, recording_owners: [],
                    tasks: list.map(([task_id, task_type, configuration]) => ({task_id, task_type, revision: 1, status: 'complete', recording: take,
                        progress: {phase: 'complete', progress_fraction: 1, detail: ''}, cameras: [], operations: [], timing: null,
                        created_at: at, updated_at: at, plan: configuration && {nodes: [], configuration}}))}));
            }, [revision, list, TAKE] as const);
        await recording();
        await page.getByRole('button', {name: /stop recording/i}).click();
        await expect.poll(() => sent.length).toBe(1);
        expect(sent[0].config).toMatchObject({calibrationTomlPath: null, skip3dWithoutCalibration: true});

        const line = page.getByRole('status').filter({hasText: 'Recorded. 3D processing needs a calibration first.'});
        await expect(line).toHaveCount(0);
        const skipped = {skip_3d_without_calibration: true, stop_stage: 'observations'};
        await tasks(1, ['mocap:1', 'mocap', skipped]);
        await expect(line).toBeVisible();
        await expect(page.getByRole('alert').filter({hasText: 'Motion capture'})).toHaveCount(0);
        if (process.env.PICTURE) await page.screenshot({path: process.env.PICTURE});
        // A calibration of the recording ends the line. An explicit 2D run never shows it.
        await tasks(2, ['mocap:1', 'mocap', skipped], ['calibration:2', 'calibration', null]);
        await expect(line).toHaveCount(0);
        await tasks(3, ['mocap:3', 'mocap', {skip_3d_without_calibration: false, stop_stage: 'observations'}]);
        await expect(line).toHaveCount(0);
        await tasks(4, ['mocap:4', 'mocap', {skip_3d_without_calibration: true, stop_stage: 'reconstruction'}]);
        await expect(line).toHaveCount(0);
    } finally {
        await server.close();
    }
});
