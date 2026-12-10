// The Certification dialog during a check (ADR-3YWF): no progress for 180 s shows "hung" and stops the icon, a lost
// connection shows "The server stopped" and stops the icon, and progress or a new connection clears each line, with no
// page refresh. The start button reads "Running..." and is disabled and grey while the server state has a quick-level
// run, also when hung, and reads "Run quick checks" again, teal and enabled, once the state has no run (ADR-2CC2).
import {test, expect} from '@playwright/test';
import {resolve} from 'node:path';

test('the dialog shows a hung check and a stopped server, and clears each when progress or the server comes back', async ({page}) => {
    test.setTimeout(120000);
    // The whole app from source, without the Electron plugin of vite.config.ts; this page plays the server.
    const {createServer} = await import('vite');
    const react = (await import('@vitejs/plugin-react')).default;
    const server = await createServer({configFile: false, root: resolve('.'), logLevel: 'error',
        resolve: {alias: {'@': resolve('src')}}, plugins: [react()],
        server: {host: '127.0.0.1', port: 0, hmr: false, watch: null}});
    await server.listen();
    try {
        await page.clock.install();
        const plan = (name: string) => ({package: name, seconds_estimate: 30, total: 5, risks: [], system_changes: [], checks: [], downloads: []});
        await page.route(/:53117\//, route => route.fulfill(route.request().url().includes('/start_check/plan')
            ? {json: {packages: ['skellycam', 'freemocap', 'skellytracker'].map(plan)}, headers: {'Access-Control-Allow-Origin': '*'}}
            : {status: 404, json: {}, headers: {'Access-Control-Allow-Origin': '*'}}));
        let serverUp = true;
        let socket: {close: () => Promise<void>} | undefined;
        await page.routeWebSocket(/:53117\//, ws => { if (serverUp) socket = ws; else void ws.close(); });
        await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
        await page.goto(server.resolvedUrls!.local[0]);
        await expect(page.getByRole('button', {name: 'Certification'}).first()).toBeVisible({timeout: 60000});
        const progress = (done: number) => page.evaluate(async done => {
            const {store} = await import('/src/store/store.ts');
            const {serverStateReceived} = await import('/src/store/slices/connection/connection-slice.ts');
            store.dispatch(serverStateReceived({server_pid: 7, state: {camera_groups: {}, realtime_pipelines: [], certification: {
                host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], pending_reports: [], start_required: true, start_results: [],
                run: {level: 'quick', items: [], state: 'running', done, total: 5, package: 'freemocap', rows: []}}}} as never));
        }, done);

        const dialog = page.getByRole('dialog', {name: 'Certify FreeMoCap on this system'});
        const alert = dialog.getByRole('alert');
        const icon = dialog.getByRole('img', {name: 'Running'});
        await progress(1);
        await expect(icon).toHaveCSS('animation-play-state', 'running');
        await page.clock.fastForward(179_000);
        await expect(alert).toHaveCount(0);
        await page.clock.fastForward(1_000);
        await expect(alert).toHaveText('The check hung: no progress for 3 minutes. Close FreeMoCap, then start it again and try again.');
        await expect(icon).toHaveCSS('animation-play-state', 'paused');
        // The start button follows the server's run, not the line: "Running..." and disabled while the run is reported.
        await expect(dialog.getByRole('button', {name: 'Running...'})).toBeDisabled();
        await expect(dialog.getByRole('button', {name: 'Running...'})).toHaveClass(/secondary/);

        // Progress clears it at once, and starts the 180 s again.
        await progress(2);
        await expect(alert).toHaveCount(0);
        await expect(icon).toHaveCSS('animation-play-state', 'running');

        // The server stops during the check: the connection drops and the icon stops; the state clears at the first try
        // of a new connection, after 5 s, and then no row turns.
        serverUp = false;
        await socket!.close();
        await expect(alert).toHaveText('The server stopped. Close FreeMoCap, then start it again and try again.');
        await expect(icon).toHaveCSS('animation-play-state', 'paused');
        await page.clock.fastForward(5_000);
        await expect(icon).toHaveCount(0);
        await expect(dialog.getByRole('button', {name: 'Run quick checks'})).toBeEnabled();
        await expect(dialog.getByRole('button', {name: 'Run quick checks'})).toHaveClass(/primary accent/);
        await page.clock.fastForward(181_000);  // the client tries again; no server answers
        await expect(alert).toHaveText('The server stopped. Close FreeMoCap, then start it again and try again.');

        // A server answers again: the new connection clears the line, and its state shows the check.
        serverUp = true;
        await page.clock.fastForward(5_000);
        await expect(alert).toHaveCount(0);
        await progress(3);
        await expect(icon).toHaveCSS('animation-play-state', 'running');
        await expect(alert).toHaveCount(0);
    } finally {
        await server.close();
    }
});
