// The "View reports" pop-up of the Certification dialog: a long report scrolls in the body above the footer, and no
// report content (the JSON data block or the summary) shows under or below the footer.
import {test, expect} from '@playwright/test';
import {resolve} from 'node:path';

const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': '*'};
const DATA = JSON.stringify({rows: Array.from({length: 200}, (_, index) => ({check: `check-${index}`, result: 'pass'}))}, null, 2);
const CONTENT = `# Certification report\n\n${Array.from({length: 40}, (_, index) => `Summary line ${index}.`).join('\n\n')}\n\n\`\`\`json\n${DATA}\n\`\`\`\n`;

test('a long report scrolls above the footer, and nothing of it shows below the footer', async ({page}) => {
    test.setTimeout(120000);
    const {createServer} = await import('vite');
    const react = (await import('@vitejs/plugin-react')).default;
    const server = await createServer({configFile: false, root: resolve('.'), logLevel: 'error',
        resolve: {alias: {'@': resolve('src')}}, plugins: [react()], server: {host: '127.0.0.1', port: 0, hmr: false, watch: null}});
    await server.listen();
    try {
        await page.route(/:53117\//, route => {
            const request = route.request();
            const url = request.url();
            if (request.method() === 'OPTIONS') return route.fulfill({status: 204, headers: CORS});
            if (url.endsWith('/hand_in/file')) return route.fulfill({json: {file_name: 'report.md', size_bytes: CONTENT.length, fits_relay: true,
                content: CONTENT, left_out: [], sha256: '0'.repeat(64)}, headers: CORS});
            if (url.endsWith('/hand_in')) return route.fulfill({json: {relay_enabled: true, reports: [], outbox: []}, headers: CORS});
            return route.fulfill({status: 404, json: {}, headers: CORS});
        });
        await page.routeWebSocket(/:53117\//, () => undefined);
        await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
        await page.setViewportSize({width: 1200, height: 800});
        await page.goto(server.resolvedUrls!.local[0]);
        await expect(page.getByRole('button', {name: 'Certification'}).first()).toBeVisible({timeout: 60000});
        await page.evaluate(async () => {
            const {store} = await import('/src/store/store.ts');
            const {serverStateReceived} = await import('/src/store/slices/connection/connection-slice.ts');
            store.dispatch(serverStateReceived({server_pid: 7, state: {camera_groups: {}, realtime_pipelines: [], certification: {
                host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], start_required: false,
                start_results: [{package: 'freemocap', result: 'pass'}], pending_reports: [{report_id: 'r0', has_failure: false}]}}} as never));
        });
        await page.getByRole('button', {name: 'Certification'}).first().click();
        await page.getByRole('dialog', {name: 'Certify FreeMoCap on this system'}).getByRole('button', {name: 'View reports'}).click();
        const popup = page.getByRole('dialog', {name: 'View reports'});
        await expect(popup.locator('pre')).toBeVisible();
        const footer = popup.getByRole('button', {name: 'Do not send and open FreeMoCap'});

        for (let step = 0; step < 12; step += 1) {
            const box = (await popup.boundingBox())!;
            const button = (await footer.boundingBox())!;
            // Each point from the bottom of the footer's buttons to the edge of the box shows no report content.
            const leaks = await page.evaluate(({x, top, bottom}) => {
                const found: string[] = [];
                for (let y = Math.ceil(top) + 1; y < bottom - 1; y += 1) {
                    const element = document.elementFromPoint(x, y);
                    const content = element?.closest('pre, h2, h3, table, ul, blockquote, p');
                    if (content) found.push(`${y}: ${content.tagName} ${content.textContent?.slice(0, 30)}`);
                }
                return found;
            }, {x: box.x + box.width / 2, top: button.y + button.height, bottom: box.y + box.height});
            expect(leaks, `scroll step ${step}`).toEqual([]);
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
            await page.mouse.wheel(0, 250);
        }
        // The body scrolled (the heading went up out of the box), and the footer is still in sight.
        expect((await popup.getByRole('heading', {name: 'Certification report'}).boundingBox())!.y).toBeLessThan((await popup.boundingBox())!.y);
        await expect(footer).toBeInViewport();
    } finally {
        await server.close();
    }
});
