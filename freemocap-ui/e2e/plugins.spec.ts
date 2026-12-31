import {test, expect, type Page} from '@playwright/test';
import {build} from 'esbuild';
import {resolve} from 'node:path';

test.use({channel: process.env.PLAYWRIGHT_CHANNEL || process.env.FREEMOCAP_TEST_BROWSER_CHANNEL || undefined});

const PIPELINE = {key: 'my-mouse@example', name: 'My mouse', description: '3 points.', version: '1.0.0', source: 'user', channel: 'user', is_default: false, made_by_user: true,
    experimental: false, problem: null, files: [], models: [], ready: true, removes: [], shares: [], own_file: 'C:/data/my-mouse.yaml', commercial_use: 'permitted', training: 'unknown'};
const PLUGIN = {name: 'example', title: 'Example', summary: 'Turns a text file into a model.', type: 'converter', version: '0.1.0', author: null, origin: 'by_hand', source: null, experimental: true, update: null, problem: null,
    download_bytes: null, installed_bytes: null, has_data: true, folder: 'C:/data/downloads/plugins/example'};
const SCREENS = [
    {title: 'Choose project', type: 'object', required: ['folder'], properties: {folder: {type: 'string', format: 'directory-path', title: 'Project folder'}}},
    {title: 'Choose model', type: 'object', required: ['key'], properties: {key: {type: 'string', format: 'password', title: 'Key'}, size: {type: 'integer', title: 'Picture size', default: 256}}},
];

const PICTURE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="700"><rect width="600" height="700" fill="teal"/></svg>')}`;

async function open(page: Page) {
    const server = {ready: false, allowed: false, removed: null as unknown, sources: [] as Record<string, unknown>[], checks: 0, imported: false, polls: 0, answers: [] as Record<string, unknown>[],
        job: null as Record<string, unknown> | null, launch: null as Record<string, unknown> | null};
    const screen = (index: number, errors = {}) => ({number: server.answers.length + 1, form: SCREENS[index], values: {}, errors});
    page.on('pageerror', error => {throw error;});
    await page.route('**/*', async route => {
        const path = new URL(route.request().url()).pathname, body = route.request().postDataJSON;
        const given = () => body.call(route.request()) as any;
        if (path.endsWith('/onnx/library')) return route.fulfill({json: {folder: 'C:/data/downloads', download: server.job, library: {pipelines: server.imported ? [PIPELINE] : [], models: [],
            execution_providers: [], sources: [], skipped_sources: [], online: true}}});
        if (path.endsWith('/onnx/pipelines/download')) {
            if (server.job && ++server.polls >= 2) {server.ready = true; server.job = {...server.job, state: 'done'};}
            return route.fulfill({json: server.job});
        }
        if (path.endsWith('/plugins')) return route.fulfill({json: {plugins: server.removed ? [] : [{...PLUGIN, ready: server.ready, ask_first: !server.allowed}],
            folder: 'C:/data/downloads/plugins', sources: server.sources, skipped_sources: [], launch: server.launch, download: server.job}});
        if (path.endsWith('/onnx/library/check')) {server.checks++; return route.fulfill({json: {error: null}});}
        if (path.endsWith('/plugins/sources')) {
            if (!given().address.startsWith('https://')) return route.fulfill({status: 409, json: {detail: 'This is not a list of plugins.'}});
            server.sources.push({name: 'lab', enabled: true, official: false, ...given()});
            return route.fulfill({status: 204});
        }
        if (path.endsWith('/plugins/sources/lab')) {
            if (route.request().method() === 'DELETE') server.sources = [];
            else Object.assign(server.sources[0], given());
            return route.fulfill({status: 204});
        }
        if (path.endsWith('/plugins/install')) return route.fulfill({status: 202, json: server.job =
            {kind: 'plugin', name: given().name, state: 'running', phase: 'install', bytes_done: 0, bytes_total: null, error: null, files: []}});
        if (path.endsWith('/plugins/launch')) {
            server.allowed ||= given().allowed;
            server.launch = {name: 'example', title: 'Example', state: 'running', fraction: null, text: '', notices: [], pictures: [], address: null, screen: screen(0), keys: [], message: '', log: 'C:/log'};
            return route.fulfill({status: 202, json: server.launch});
        }
        if (path.endsWith('/plugins/launch/answer')) {
            const {answers} = given();
            server.answers.push(answers);
            if (answers.key) {
                server.imported = true;
                server.launch = {...server.launch, state: 'imported', screen: null, keys: [PIPELINE.key], pictures: ['The best box', 'The points']};
            } else server.launch = {...server.launch, screen: answers.folder === 'C:/lab/mouse' ? screen(1) : screen(0, {folder: 'This folder has no file points.txt.'})};
            return route.fulfill({status: 204});
        }
        if (path.includes('/plugins/launch/picture')) return route.fulfill({json: {address: PICTURE}});
        if (path.endsWith('/plugins/launch/cancel')) return route.fulfill({json: server.launch = {...server.launch, state: 'cancelled', screen: null}});
        if (path.endsWith('/plugins/remove')) {server.removed = given(); return route.fulfill({status: 204});}
        return route.fulfill({contentType: 'text/html', body: '<div id="root"></div>'});
    });
    await page.addInitScript(() => {
        const answers = (window as any).pickerAnswers = [] as string[];
        (window as any).electronAPI = {baseDataFolder: 'C:/fixture', invoke: async () => ({json: answers.shift() ?? null})};
    });
    await page.setViewportSize({width: 1280, height: 860});
    await page.goto('https://plugins.test/');
    const bundle = await build({stdin: {contents: `
        import React from 'react'; import {createRoot} from 'react-dom/client'; import {Provider} from 'react-redux';
        import './src/index.css'; import {store} from './src/store/store';
        import {serverStateReceived, wsConnectionChanged} from './src/store/slices/connection/connection-slice';
        import TrackingDownloadsWindow from './src/components/tracking-downloads/TrackingDownloadsWindow';
        import {openTrackingDownloads} from './src/components/tracking-downloads/open-tracking-downloads';
        window.connect = connected => store.dispatch(wsConnectionChanged(connected));
        // The server sends its state again when its list of pipelines changes.
        window.sendState = pid => store.dispatch(serverStateReceived({server_pid: pid, state: {camera_groups: {}, realtime_pipelines: []}, tracking_pipelines: []}));
        window.connect(true); window.sendState(1); openTrackingDownloads();
        createRoot(document.getElementById('root')).render(<Provider store={store}><TrackingDownloadsWindow/></Provider>);
    `, resolveDir: resolve('.'), loader: 'tsx'}, bundle: true, write: false, outdir: 'plugins-bundle', format: 'esm',
        loader: {'.yaml': 'text', '.svg': 'dataurl', '.png': 'dataurl', '.webp': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl'},
        external: ['/images/*', '../images/*', '/fonts/*'], alias: {'@': resolve('src')}});
    for (const output of bundle.outputFiles) await (output.path.endsWith('.css') ? page.addStyleTag({content: output.text}) : page.addScriptTag({content: output.text, type: 'module'}));
    await page.getByRole('button', {name: 'Convert your own model…'}).click();
    return server;
}
const dialogOf = (page: Page) => page.getByRole('dialog', {name: /^Example/});
const launchOf = (page: Page) => page.getByRole('button', {name: 'Launch', exact: true});
const choose = async (page: Page, folder: string) => {
    await page.evaluate(value => (window as any).pickerAnswers.push(value), folder);
    await dialogOf(page).locator('.setting-path-button').click();
    await dialogOf(page).getByRole('button', {name: 'Next'}).click();
};

test('a user installs a copied plugin, allows it, answers its screens and finds the new pipeline', async ({page}) => {
    const server = await open(page);
    await page.getByRole('button', {name: 'Install', exact: true}).click();
    await expect(launchOf(page)).toBeVisible({timeout: 10000});
    await launchOf(page).click();
    await expect(page.getByText('A plugin is a program.')).toBeVisible();
    expect(server.launch).toBeNull(); // the question comes before the program
    await page.getByRole('button', {name: 'Allow and launch'}).click();

    await choose(page, 'C:/lab/empty');
    await expect(dialogOf(page).getByRole('alert')).toHaveText('This folder has no file points.txt.');
    await choose(page, 'C:/lab/mouse');
    const key = dialogOf(page).getByRole('textbox', {name: 'Key'});
    await expect(key).toHaveAttribute('type', 'password');
    await key.fill('secret');

    // The window closes and opens while the plugin waits. The answer that was not sent is gone, and with it the password.
    await dialogOf(page).getByRole('button', {name: 'Close', exact: true}).last().click();
    await expect(page.getByText('Needs your answer')).toBeVisible();
    await launchOf(page).click();
    await expect(key).toHaveValue('');
    await key.fill('secret');
    await dialogOf(page).getByRole('button', {name: 'Next'}).click();

    await expect(dialogOf(page).getByRole('img', {name: 'The points'})).toBeVisible();
    await expect(dialogOf(page).getByText('The import is done.')).toBeInViewport({ratio: 1}); // the pictures do not hide the result
    expect(server.answers.at(-1)).toEqual({key: 'secret', size: 256});
    await page.evaluate(() => (window as any).sendState(1));
    await dialogOf(page).getByRole('button', {name: 'Show the pipeline'}).click();
    await expect(page.getByRole('complementary', {name: 'Details of My mouse'})).toBeVisible();
});

test('after a stop, a failure or a new server, Launch starts the plugin again', async ({page}) => {
    const server = await open(page);
    Object.assign(server, {ready: true, allowed: true});
    await page.getByRole('button', {name: 'Check for new'}).click();
    await launchOf(page).click();
    await dialogOf(page).getByRole('button', {name: 'Stop the plugin'}).click();
    await expect(dialogOf(page).getByText('You stopped the plugin.')).toBeVisible();
    await dialogOf(page).getByRole('button', {name: 'Close', exact: true}).last().click();

    await launchOf(page).click();
    await expect(dialogOf(page).getByRole('button', {name: 'Next'})).toBeVisible();
    server.launch = {...server.launch, state: 'failed', screen: null, message: 'The file is broken.'};
    await expect(dialogOf(page).getByRole('alert')).toHaveText('The file is broken.');
    await dialogOf(page).getByRole('button', {name: 'Close', exact: true}).last().click();

    // The server stops with the plugin and starts again. It knows nothing of the launch.
    await launchOf(page).click();
    await expect(dialogOf(page).getByRole('button', {name: 'Next'})).toBeVisible();
    await page.evaluate(() => (window as any).connect(false));
    server.launch = null;
    await page.evaluate(() => {(window as any).connect(true); (window as any).sendState(2);});
    await expect(dialogOf(page)).toBeHidden();
    await launchOf(page).click();
    await expect(dialogOf(page).getByRole('button', {name: 'Next'})).toBeVisible();
});

test('the user adds, labels, stops and removes a source of plugins', async ({page}) => {
    const server = await open(page);
    await page.getByRole('button', {name: 'Online sources'}).click();
    const table = page.getByRole('table', {name: 'Plugins'}), address = table.getByRole('textbox');
    await address.fill('lab');
    await table.getByRole('button', {name: 'Add'}).click();
    await expect(page.getByRole('alert')).toHaveText('This is not a list of plugins.');
    await expect(address).toHaveValue('lab');
    await address.fill('https://lab.example/plugins.json');
    await table.getByRole('switch', {name: 'The new source of plugins is experimental'}).click();
    await address.press('Enter');
    await expect(table.getByText('lab.example/plugins.json')).toBeVisible();
    await expect(address).toHaveValue('');
    expect(server.sources).toEqual([{name: 'lab', enabled: true, official: false, address: 'https://lab.example/plugins.json', experimental: true}]);
    await expect.poll(() => server.checks).toBe(1); // its plugins show at once
    if (process.env.SHOT) await page.screenshot({path: `${process.env.SHOT}/sources.png`});
    await table.getByRole('switch', {name: 'lab.example/plugins.json is experimental'}).click();
    await expect.poll(() => server.sources[0].experimental).toBe(false);
    await table.getByRole('switch', {name: 'Look in lab.example/plugins.json'}).click();
    await expect.poll(() => server.sources[0].enabled).toBe(false);
    await table.getByRole('button', {name: 'Remove lab.example/plugins.json'}).click();
    await expect(table.getByText('None added yet.')).toBeVisible();
    await page.getByRole('dialog', {name: 'Online sources'}).getByRole('button', {name: 'Close', exact: true}).last().click();
    await page.getByRole('button', {name: 'Details of Example'}).click();
    await expect(page.getByText('Experimental: for tests, not for recordings that matter.')).toBeVisible();
    if (process.env.SHOT) await page.screenshot({path: `${process.env.SHOT}/tab.png`});
});

test('a removal asks about what the plugin remembers', async ({page}) => {
    const server = await open(page);
    await page.getByRole('button', {name: 'Details of Example'}).click();
    await page.getByRole('button', {name: 'Remove', exact: true}).click();
    await page.getByRole('checkbox', {name: /Also delete what it remembers/}).check();
    await page.getByRole('dialog', {name: 'Remove Example?'}).getByRole('button', {name: 'Remove', exact: true}).click();
    await expect(page.getByText('copy its folder into the plugins folder')).toBeVisible();
    expect(server.removed).toEqual({name: 'example', with_data: true});
});
