// The Certification dialog and its "View reports" pop-up: long content scrolls in the body between the header and the
// footer, and no content (the JSON data block, the summary, the list of reports) shows under or below the footer.
import {test, expect, type Locator, type Page} from './fixtures/network-guard';
import {resolve} from 'node:path';

const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': '*'};
const DATA = JSON.stringify({rows: Array.from({length: 200}, (_, index) => ({check: `check-${index}`, result: 'pass'}))}, null, 2);
const CONTENT = `# Certification report\n\n${Array.from({length: 40}, (_, index) => `Summary line ${index}.`).join('\n\n')}\n\n\`\`\`json\n${DATA}\n\`\`\`\n`;
const CONTENT_TAGS = 'pre, h2, h3, table, ul, li, blockquote, p, label, textarea';

/** Opens the app from source with the server state of `pendingCount` pending reports; the page plays the server. */
async function openDialog(page: Page, pendingCount: number) {
    const {createServer} = await import('vite');
    const react = (await import('@vitejs/plugin-react')).default;
    const server = await createServer({configFile: false, root: resolve('.'), logLevel: 'error',
        resolve: {alias: {'@': resolve('src')}}, plugins: [react()], server: {host: '127.0.0.1', port: 0, hmr: false, watch: null}});
    await server.listen();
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
    await page.evaluate(async count => {
        const {store} = await import('/src/store/store.ts');
        const {serverStateReceived} = await import('/src/store/slices/connection/connection-slice.ts');
        store.dispatch(serverStateReceived({server_pid: 7, state: {camera_groups: {}, realtime_pipelines: [], certification: {
            host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], start_required: false, start_results: [{package: 'freemocap', result: 'pass'}],
            pending_reports: Array.from({length: count}, (_, index) => ({report_id: `r${index}`, has_failure: index % 2 === 0}))}}} as never));
    }, pendingCount);
    await page.getByRole('button', {name: 'Certification'}).first().click();
    return server;
}

/** Scrolls the box in steps; at each step, no point from the bottom of the footer button to the edge of the box shows content. */
async function expectNothingUnderFooter(page: Page, box: Locator, footerButton: Locator) {
    for (let step = 0; step < 12; step += 1) {
        const outer = (await box.boundingBox())!;
        const button = (await footerButton.boundingBox())!;
        const leaks = await page.evaluate(({x, top, bottom, tags}) => {
            const found: string[] = [];
            for (let y = Math.ceil(top) + 1; y < bottom - 1; y += 1) {
                const content = document.elementFromPoint(x, y)?.closest(tags);
                if (content) found.push(`${y}: ${content.tagName} ${content.textContent?.slice(0, 30)}`);
            }
            return found;
        }, {x: outer.x + outer.width / 2, top: button.y + button.height, bottom: outer.y + outer.height, tags: CONTENT_TAGS});
        expect(leaks, `scroll step ${step}`).toEqual([]);
        await page.mouse.move(outer.x + outer.width / 2, outer.y + outer.height / 3);
        await page.mouse.wheel(0, 250);
    }
    await expect(footerButton).toBeInViewport();
}

test('a long report scrolls above the footer of the pop-up, and nothing of it shows below the footer', async ({page}) => {
    test.setTimeout(120000);
    const server = await openDialog(page, 1);
    try {
        await page.getByRole('dialog', {name: 'Certify FreeMoCap on this system'}).getByRole('button', {name: 'View reports'}).click();
        const popup = page.getByRole('dialog', {name: 'View reports'});
        await expect(popup.locator('pre')).toBeVisible();
        await expectNothingUnderFooter(page, popup, popup.getByRole('button', {name: 'Do not send and open FreeMoCap'}));
        // The body scrolled: the heading went up out of the box.
        expect((await popup.getByRole('heading', {name: 'Certification report'}).boundingBox())!.y).toBeLessThan((await popup.boundingBox())!.y);
    } finally {
        await server.close();
    }
});

test('a long list of reports scrolls above the footer of the dialog, and nothing of it shows below the footer', async ({page}) => {
    test.setTimeout(120000);
    const server = await openDialog(page, 60);
    try {
        const dialog = page.getByRole('dialog', {name: 'Certify FreeMoCap on this system'});
        await expect(dialog.getByRole('button', {name: 'View reports'})).toBeVisible();
        await expectNothingUnderFooter(page, dialog, dialog.getByRole('button', {name: 'Send reports + Continue'}));
        // The body scrolled: the start check's heading went up out of the box.
        expect((await dialog.getByText('Quick system checks to run:').boundingBox())!.y).toBeLessThan((await dialog.boundingBox())!.y);
    } finally {
        await server.close();
    }
});
