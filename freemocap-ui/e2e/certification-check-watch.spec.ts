// The Certification dialog during a check (ADR-3YWF, ADR-X57J): a heartbeat each 30 s keeps a silent check from "hung";
// no progress and no heartbeat for 180 s shows "hung" and stops the icon, a lost connection shows "The server stopped"
// and no row turns, and progress or a new connection clears each line, with no page refresh. The start button reads "Running..." and is disabled and grey while the server state has a quick-level
// run, also when hung, and reads "Run quick checks" again, teal and enabled, once the state has no run and no start
// result (ADR-2CC2). A double click sends one start; a refusal because a quick-level check already runs does not show,
// and the refusal of a running full benchmark shows (ADR-2CC2).
import {test, expect, type Page} from './fixtures/network-guard';
import {resolve} from 'node:path';

const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': '*'};
const plan = (name: string) => ({package: name, seconds_estimate: 30, total: 5, risks: [], system_changes: [], checks: [], downloads: []});

/** The whole app from source, without the Electron plugin of vite.config.ts; the page plays the server. */
async function serveApp() {
    const {createServer} = await import('vite');
    const react = (await import('@vitejs/plugin-react')).default;
    const server = await createServer({configFile: false, root: resolve('.'), logLevel: 'error',
        resolve: {alias: {'@': resolve('src')}}, plugins: [react()],
        server: {host: '127.0.0.1', port: 0, hmr: false, watch: null}});
    await server.listen();
    return server;
}

/** The server state with this certification run (none: no run). */
const sendState = (page: Page, run?: object) => page.evaluate(async run => {
    const {store} = await import('/src/store/store.ts');
    const {serverStateReceived} = await import('/src/store/slices/connection/connection-slice.ts');
    store.dispatch(serverStateReceived({server_pid: 7, state: {camera_groups: {}, realtime_pipelines: [], certification: {
        host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], pending_reports: [], start_required: true, start_results: [],
        ...(run ? {run} : {})}}} as never));
}, run);

test('the dialog shows a hung check and a stopped server, and clears each when progress or the server comes back', async ({page}) => {
    test.setTimeout(120000);
    const server = await serveApp();
    try {
        await page.clock.install();
        await page.route(/:53117\//, route => route.fulfill(route.request().url().includes('/start_check/plan')
            ? {json: {packages: ['skellycam', 'freemocap', 'skellytracker'].map(plan)}, headers: CORS}
            : {status: 404, json: {}, headers: CORS}));
        let serverUp = true;
        let socket: {close: () => Promise<void>} | undefined;
        await page.routeWebSocket(/:53117\//, ws => { if (serverUp) socket = ws; else void ws.close(); });
        await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
        await page.goto(server.resolvedUrls!.local[0]);
        await expect(page.getByRole('button', {name: 'Certification'}).first()).toBeVisible({timeout: 60000});
        const progress = (done: number, heartbeat = 0) => sendState(page, {level: 'quick', items: [], state: 'running', done,
            total: 5, package: 'freemocap', rows: [], heartbeat});

        const dialog = page.getByRole('dialog', {name: 'Certify FreeMoCap on this system'});
        const alert = dialog.getByRole('alert');
        const icon = dialog.getByRole('img', {name: 'Running'});
        await progress(1);
        await expect(icon).toHaveCSS('animation-play-state', 'running');
        // A silent check for 5 minutes: the heartbeat each 30 s keeps the line away.
        for (let beat = 1; beat <= 10; beat += 1) {
            await page.clock.fastForward(30_000);
            await progress(1, beat);
        }
        await expect(alert).toHaveCount(0);
        await expect(icon).toHaveCSS('animation-play-state', 'running');
        await page.clock.fastForward(179_000);
        await expect(alert).toHaveCount(0);
        await page.clock.fastForward(1_000);
        await expect(alert).toHaveText('The check hung: no progress for 3 minutes. Restart FreeMoCap and try again.');
        await expect(icon).toHaveCSS('animation-play-state', 'paused');
        // The start button follows the server's run, not the line: "Running..." and disabled while the run is reported.
        await expect(dialog.getByRole('button', {name: 'Running...'})).toBeDisabled();
        await expect(dialog.getByRole('button', {name: 'Running...'})).toHaveClass(/secondary/);

        // Progress clears it at once, and starts the 180 s again.
        await progress(2);
        await expect(alert).toHaveCount(0);
        await expect(icon).toHaveCSS('animation-play-state', 'running');

        // The server stops during the check: the connection drops, the state clears at once (ADR-TPG7), and then no
        // row turns.
        serverUp = false;
        await socket!.close();
        await expect(alert).toHaveText('The server stopped. Restart FreeMoCap and try again.');
        await expect(icon).toHaveCount(0);
        await expect(dialog.getByRole('button', {name: 'Run quick checks'})).toBeEnabled();
        await expect(dialog.getByRole('button', {name: 'Run quick checks'})).toHaveClass(/primary accent/);
        await page.clock.fastForward(181_000);  // the client tries again; no server answers
        await expect(alert).toHaveText('The server stopped. Restart FreeMoCap and try again.');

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

test('a double click sends one start, and a refusal because a quick check already runs does not show', async ({page}) => {
    test.setTimeout(120000);
    const server = await serveApp();
    try {
        let starts = 0;
        let answerStart: (() => void) | undefined;
        let refusal = {code: 'quick-check-running', message: 'The start check is running; the quick check start was refused. Start again when the check ends.'};
        await page.route(/:53117\//, async route => {
            const request = route.request();
            if (request.method() === 'OPTIONS') return route.fulfill({status: 204, headers: CORS});
            if (request.url().includes('/start_check/plan')) return route.fulfill({json: {packages: ['skellycam', 'freemocap', 'skellytracker'].map(plan)}, headers: CORS});
            if (request.method() === 'POST' && request.url().endsWith('/start_check')) {
                starts += 1;
                if (starts === 1) await new Promise<void>(release => { answerStart = release; });  // held until the test lets it go
                return route.fulfill(starts === 1 ? {status: 202, json: {}, headers: CORS} : {status: 409, json: {detail: refusal}, headers: CORS});
            }
            return route.fulfill({status: 404, json: {}, headers: CORS});
        });
        await page.routeWebSocket(/:53117\//, () => undefined);
        await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
        await page.goto(server.resolvedUrls!.local[0]);
        await expect(page.getByRole('button', {name: 'Certification'}).first()).toBeVisible({timeout: 60000});
        await sendState(page);

        const dialog = page.getByRole('dialog', {name: 'Certify FreeMoCap on this system'});
        await dialog.getByRole('button', {name: 'Run quick checks'}).dblclick();
        // While this window's start waits for its answer, the button is "Running...", grey and disabled.
        await expect(dialog.getByRole('button', {name: 'Running...'})).toBeDisabled();
        await expect.poll(() => answerStart !== undefined).toBe(true);
        answerStart!();
        await expect(dialog.getByRole('button', {name: 'Run quick checks'})).toBeEnabled();
        expect(starts).toBe(1);

        // A click before the server state shows the run: the server refuses, and nothing shows beside the button.
        await dialog.getByRole('button', {name: 'Run quick checks'}).click();
        await expect.poll(() => starts).toBe(2);
        await expect(dialog.getByRole('button', {name: 'Run quick checks'})).toBeEnabled();
        await expect(dialog.getByRole('alert')).toHaveCount(0);

        // The same code while the server state has a full benchmark: its refusal shows.
        refusal = {code: 'quick-check-running', message: 'The full benchmark is running; the quick check start was refused. Start again when the check ends.'};
        await sendState(page, {level: 'full', items: [], state: 'running', done: 1, package: 'skellytracker', rows: []});
        await dialog.getByRole('button', {name: 'Run quick checks'}).click();
        await expect(dialog.getByRole('alert')).toHaveText(/The full benchmark is running; the quick check start was refused/);
    } finally {
        await server.close();
    }
});
