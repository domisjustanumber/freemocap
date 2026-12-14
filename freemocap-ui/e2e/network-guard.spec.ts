// The tests of the guard in fixtures/network-guard.ts. They need no server on port 53117: the guard lists what it refuses.
import {test, expect, _electron as electron, allowPort, takeBlocked, type Page} from './fixtures/network-guard';
import {createServer} from 'node:http';
import {writeFile} from 'node:fs/promises';
import {type AddressInfo} from 'node:net';

const TUNNEL = 'WebSocket or https 127.0.0.1:53117';

/** Send one HTTP request and open one WebSocket. Both must fail. */
async function sendBoth(page: Page): Promise<void> {
    expect(await page.evaluate(async () => [
        await fetch('http://127.0.0.1:53117/health', {mode: 'no-cors'}).then(() => 'answered', () => 'refused'),
        await new Promise(resolve => {
            const socket = new WebSocket('ws://127.0.0.1:53117/');
            socket.onopen = () => resolve('opened');
            socket.onerror = () => resolve('refused');
        }),
    ])).toEqual(['refused', 'refused']);
}

test('refuses HTTP and WebSocket to port 53117 from the page and from a context of the spec', async ({page, browser}) => {
    await sendBoth(page);
    expect(takeBlocked()).toEqual(['GET http://127.0.0.1:53117/health', TUNNEL]);
    const context = await browser.newContext();
    await sendBoth(await context.newPage());
    await context.close();
    expect(takeBlocked()).toEqual(['GET http://127.0.0.1:53117/health', TUNNEL]);
});

test('refuses port 53117 for the request fixture and as an allowed port', async ({request}) => {
    expect((await request.get('http://127.0.0.1:53117/health')).status()).toBe(403); // the answer of the guard
    expect(takeBlocked()).toEqual([TUNNEL]);
    expect(() => allowPort(53117)).toThrow('the real FreeMoCap server');
});

test('passes a server of the spec and refuses each other port and host', async ({page}) => {
    const server = createServer((_, response) => response.end('own server'));
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    try {
        await page.goto(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
        await expect(page.locator('body')).toHaveText('own server');
        for (const url of ['http://127.0.0.1:53118/', 'http://outside.test/']) {
            await expect(page.goto(url)).rejects.toThrow();
            expect(takeBlocked()).toEqual([`GET ${url}`]);
        }
    } finally {server.close();}
});

test('refuses the first request of an Electron window', async ({}, info) => {
    const entry = info.outputPath('main.cjs');
    await writeFile(entry, `const {app, BrowserWindow} = require('electron');
        app.setPath('userData', ${JSON.stringify(info.outputPath('profile'))});
        app.whenReady().then(() => new BrowserWindow({show: false}).loadURL('http://127.0.0.1:53117/first').catch(() => {}));`);
    const app = await electron.launch({executablePath: process.env.FREEMOCAP_TEST_ELECTRON, args: [entry]});
    try {
        const page = await app.firstWindow();
        await expect.poll(() => page.url()).toContain('chrome-error:');
        expect(takeBlocked()).toEqual(['GET http://127.0.0.1:53117/first']);
        await page.goto('about:blank');
        await sendBoth(page);
        expect(takeBlocked()).toEqual(['GET http://127.0.0.1:53117/health', TUNNEL]);
    } finally {await app.close();}
});

test('a refused request fails its test', async ({page}) => {
    test.fail();
    await sendBoth(page);
});
