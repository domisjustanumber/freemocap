// The left panel opens at 360 px on each window width. A drag changes it between 280 px and 520 px, and the dragged
// width stays when the window changes size or the panel collapses and expands. The page plays the server.
import {test, expect, type Page} from './fixtures/network-guard';
import {appUrl} from './fixtures/app-server';

const SHOTS = process.env.LEFT_PANEL_SHOTS;

const panelWidth = (page: Page) => page.locator('.left-side-panel[data-panel]').evaluate(el => el.getBoundingClientRect().width);
// Within 2 px: the width settles by up to 1 px after a drag.
const expectWidth = (page: Page, px: number) => expect.poll(async () => Math.abs(await panelWidth(page) - px)).toBeLessThan(2);

async function dragHandleBy(page: Page, dx: number) {
    const box = (await page.locator('[data-panel-group-id="main-horizontal-panels"] > .resize-handle-col').boundingBox())!;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y, {steps: 10});
    await page.mouse.up();
}

test('the left panel keeps its px width and its px limits on each window width', async ({page}) => {
    test.setTimeout(120000);
    await page.route(/:53117\//, route => route.fulfill({status: 404, json: {}, headers: {'Access-Control-Allow-Origin': '*'}}));
    await page.routeWebSocket(/:53117\//, () => undefined);
    await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
    await page.setViewportSize({width: 1280, height: 800});
    await page.goto(await appUrl());
    await expect(page.locator('.left-side-panel[data-panel]')).toBeVisible({timeout: 60000});

    await expectWidth(page, 360);
    await page.setViewportSize({width: 1920, height: 1080});
    await expectWidth(page, 360);
    if (SHOTS) await page.screenshot({path: `${SHOTS}/left-panel-1920.png`});

    await dragHandleBy(page, 400);
    await expectWidth(page, 520);
    // 220 px is below the minimum but above the point where a drag collapses the panel.
    await dragHandleBy(page, -300);
    await expectWidth(page, 280);
    await dragHandleBy(page, 120);
    const dragged = await panelWidth(page);
    expect(dragged).toBeGreaterThan(390);

    await page.setViewportSize({width: 1280, height: 800});
    await expectWidth(page, dragged);

    await page.getByRole('button', {name: 'Collapse sidebar'}).click();
    await expect.poll(() => panelWidth(page)).toBeLessThan(60);
    await page.setViewportSize({width: 1600, height: 900});
    await page.getByRole('button', {name: 'Expand sidebar'}).click();
    await expectWidth(page, dragged);
});
