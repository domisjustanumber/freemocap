// Certify off and the "Download components" dialog (ADR-NDV8). The page plays the server; no request leaves the page.
// - Certify off, model files absent: the dialog opens by itself one time, with the files and the offered provider; the
//   welcome pop-up waits; "Skip" is at the left of "Download"; nothing of certify shows. After "Download" the rows stay
//   in place and the size column shows each row's status from the server state; when each item is done, the one
//   button is the teal "Continue".
// - Nothing absent: no dialog.
// - A provider that is not installed has the download icon in the list; its choice opens the dialog, and the setting
//   changes only when the install is done. A cancel keeps the old choice.
// - An experimental provider with no download asks "Use it" with the experimental text.
// - Auto that fell back to the CPU shows a notice from the server state.
import {test, expect, type Page} from './fixtures/network-guard';
import {appUrl} from './fixtures/app-server';

const SHOTS = process.env.COMPONENT_DOWNLOADS_SHOTS;
const CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*', 'Access-Control-Allow-Headers': '*'};
const FILES = ['rtmw-wholebody133:rtmw-l-256_fp16.onnx', 'rtmw-wholebody133:rtmw-l-256_fp32.onnx'].map(name => ({name,
    filename: name.split(':')[1], model: name.split(':')[0], size: 'l', precision: name.includes('fp16') ? 'fp16' : 'fp32',
    bytes: 115_000_000, licence: 'Apache-2.0'}));
const PLAN = {rtmpose_pipeline: 'default', files: FILES, total_bytes: 230_000_000, hosts: ['huggingface.co'], no_address: [], complete: false};
const COMPLETE = {...PLAN, files: [], total_bytes: 0, hosts: [], complete: true};
const row = {description: 'An EP.', install_hint: null, uses_gpu: true, devices: [], checks: [], source: 'pypi',
    catalog_status: 'ready', reason_code: null, download_bytes: 0, licences: [], jpeg_decoder: null};
const PROVIDERS = [
    {...row, key: 'cpu', label: 'CPU', usable: true, uses_gpu: false, state: 'builtin', installed: null, source: 'builtin'},
    {...row, key: 'pack-ep', label: 'Pack EP', usable: false, state: 'not_installed', installed: false, download_bytes: 420_000_000,
        licences: [{name: 'Vendor licence', url: 'https://example.org/licence'}], jpeg_decoder: 'missing'},
    {...row, key: 'plain-ep', label: 'Plain EP', usable: false, state: 'field_test', catalog_status: 'field-test', installed: null,
        source: 'builtin'},
    {...row, key: 'none-ep', label: 'None EP', usable: false, state: 'unsupported', installed: false},
];
const OFFER = {kind: 'add-pack', ep_key: 'pack-ep', download_bytes: 420_000_000, disk_bytes: 900_000_000, licence_url: null, note: ''};

interface Fake {plan: object; installs: unknown[]; downloads: unknown[]; optIns: unknown[]; installAnswer: number; providers?: object[]}

/** The page plays the server at the app's default address: every request is answered here. */
async function openApp(page: Page, fake: Fake, welcomeShown = true) {
    await page.route(/:53117\//, route => {
        const request = route.request(), url = request.url();
        const json = (body: unknown, status = 200) => route.fulfill({status, json: body, headers: CORS});
        if (request.method() === 'OPTIONS') return route.fulfill({status: 204, headers: CORS});
        if (url.endsWith('/onnx/model_files/download')) {
            fake.downloads.push(request.postDataJSON());
            return json({rtmpose_pipeline: 'default', state: 'running', bytes_done: 0, downloaded: []}, 202);
        }
        if (url.includes('/onnx/model_files')) return json(fake.plan);
        if (url.endsWith('/onnx/execution_providers/opt_in')) { fake.optIns.push(request.postDataJSON()); return json({}); }
        if (url.endsWith('/onnx/execution_providers')) return json({providers: fake.providers ?? PROVIDERS,
            detector_takes_execution_provider: {rtmpose: true, mediapipe: false}, auto_offers: [OFFER]});
        if (url.endsWith('/certify/ep_pack/install')) {
            fake.installs.push(request.postDataJSON());
            return fake.installAnswer === 202 ? json({action: 'install', execution_provider: 'pack-ep'}, 202)
                : json({detail: {code: 'cannot-install', message: 'Pack EP is refused here.'}}, fake.installAnswer);
        }
        return json({}, 404);
    });
    await page.routeWebSocket(/:53117\//, () => undefined);
    if (welcomeShown) await page.addInitScript(() => sessionStorage.setItem('freemocap.welcomeShown', 'true'));
    await page.goto(await appUrl());
}

/** The server state with certify on or off, and these extra state fields. */
const sendState = (page: Page, certifyOn: boolean, more: object = {}, certification: object = {}) => page.evaluate(
    async ({certifyOn, more, certification}) => {
        const {store} = await import('/src/store/store.ts');
        const {serverStateReceived} = await import('/src/store/slices/connection/connection-slice.ts');
        store.dispatch(serverStateReceived({server_pid: 7, state: {camera_groups: {}, realtime_pipelines: [], certification: {
            host: {name: 'h', os: 'o'}, items: [], gpu_held_by: [], pending_reports: [], start_required: false, start_results: [],
            reporting_enabled: certifyOn, ...certification}, ...more}} as never));
    }, {certifyOn, more, certification});

const fake = (plan: object = PLAN): Fake => ({plan, installs: [], downloads: [], optIns: [], installAnswer: 202});

test('certify off: the dialog offers the absent files and the provider one time, before the welcome', async ({page}) => {
    test.setTimeout(120000);
    const server = fake();
    await openApp(page, server, false);
    await sendState(page, false);
    const dialog = page.getByRole('dialog', {name: 'Download components'});
    await expect(dialog).toBeVisible({timeout: 60000});
    for (const text of ['rtmw-l-256_fp16.onnx', 'for some GPU providers', 'for the CPU provider', 'Pack EP',
        'includes the GPU JPEG decoder', 'Vendor licence', '420.0 MB']) await expect(dialog).toContainText(text);
    await expect(dialog).not.toContainText(/certif/i);
    await expect(page.getByRole('button', {name: 'Certification'})).toHaveCount(0);
    if (SHOTS) await page.screenshot({path: `${SHOTS}/first-start-dialog.png`});
    // One left edge: the paragraphs, the "File" header, the visible tick boxes and "Total". One right edge: "Size", the
    // sizes and the footer button. getBoundingClientRect, with the padding of a cell and the 12 px box of a tick box.
    const edges = await dialog.evaluate(root => {
        const textLeft = (el: Element) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft);
        const textRight = (el: Element) => el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight);
        const all = (selector: string) => [...root.querySelectorAll(selector)];
        return {
            left: {
                paragraphs: all('p.text.sm').map(el => el.getBoundingClientRect().left),
                file: textLeft(all('th')[0]),
                boxes: all('input[type="checkbox"]').map(el => { const r = el.getBoundingClientRect(); return r.left + (r.width - 12) / 2; }),
                total: textLeft(all('tbody tr:last-child td')[0]),
            },
            right: {
                size: textRight(all('th')[2]),
                sizes: all('td.num').map(textRight),
                button: [...root.querySelectorAll('button')].filter(el => el.textContent === 'Download').map(el => el.getBoundingClientRect().right)[0],
            },
        };
    });
    console.log(`component dialog edges: ${JSON.stringify(edges)}`);
    for (const left of [...edges.left.paragraphs, ...edges.left.boxes, edges.left.total]) expect(left).toBeCloseTo(edges.left.file, 0);
    for (const right of [...edges.right.sizes, edges.right.button]) expect(right).toBeCloseTo(edges.right.size, 0);
    // One line of text in each row: a wrapped row is two text lines higher than the 45 px of the tick box.
    for (const cell of await dialog.locator('tbody tr').all()) expect((await cell.boundingBox())!.height).toBeLessThan(50);
    const skip = (await dialog.getByRole('button', {name: 'Skip'}).boundingBox())!;
    const download = (await dialog.getByRole('button', {name: 'Download', exact: true}).boundingBox())!;
    expect(skip.x).toBeLessThan(download.x);
    // The welcome pop-up waits until the dialog closes.
    await expect(page.getByRole('heading', {name: /Welcome/})).toHaveCount(0);

    // Each row's top and height, to the pixel: the rows keep their place in each state.
    const rowBoxes = () => dialog.locator('tbody tr').evaluateAll(rows => rows.map(row => {
        const box = row.getBoundingClientRect();
        return [Math.round(box.top), Math.round(box.height)];
    }));
    const before = await rowBoxes();
    await dialog.getByRole('button', {name: 'Download', exact: true}).click();
    await expect.poll(() => server.downloads).toEqual([{rtmpose_pipeline: 'default', files: FILES.map(file => file.name)}]);
    await expect.poll(() => server.installs).toEqual([{execution_provider: 'pack-ep'}]);
    // The progress of each job comes from the server state, in the size column of its row: the first file has 50 of its
    // 115 MB, the second waits, the pack is at 25%.
    await sendState(page, false, {model_download: {rtmpose_pipeline: 'default', state: 'running', bytes_done: 50_000_000,
        total_bytes: 230_000_000, current_file: FILES[0].filename, downloaded: []}},
        {pack_run: {action: 'install', execution_provider: 'pack-ep', phase: 'download', fraction: 0.25}});
    const statuses = dialog.locator('tbody td[role="status"]');
    await expect(statuses).toHaveText(['43%', 'Waiting', '25%']);
    await expect(dialog.getByRole('img', {name: 'Running'})).toHaveCount(2);
    await expect(dialog.getByRole('columnheader', {name: 'Status'})).toBeVisible();
    expect(await rowBoxes()).toEqual(before);
    for (const name of ['Cancel download', 'Cancel install']) await expect(dialog.getByRole('button', {name, exact: true})).toBeVisible();
    // The person can close the dialog while they run.
    await expect(dialog.getByRole('button', {name: 'Close', exact: true})).toBeVisible();
    if (SHOTS) await page.screenshot({path: `${SHOTS}/downloads-mid.png`});

    // Each item done: "Done" in each row and the one teal "Continue", which closes the dialog.
    server.plan = COMPLETE;
    server.providers = PROVIDERS.map(item => item.key === 'pack-ep' ? {...item, usable: true, state: 'ready', installed: true} : item);
    await sendState(page, false, {model_download: {rtmpose_pipeline: 'default', state: 'done', bytes_done: 230_000_000,
        total_bytes: 230_000_000, downloaded: FILES.map(file => file.name)}},
        {last_pack_result: {action: 'install', execution_provider: 'pack-ep', result: 'done'}});
    await expect(statuses).toHaveText(['Done', 'Done', 'Done']);
    // The footer then holds only the teal button, which is 2 px lower than a secondary one: the centred dialog moves
    // 1 px. The rows keep their heights.
    for (const [index, [top, height]] of (await rowBoxes()).entries()) {
        expect(Math.abs(top - before[index][0])).toBeLessThanOrEqual(1);
        expect(height).toBe(before[index][1]);
    }
    const next = dialog.getByRole('button', {name: 'Continue', exact: true});
    await expect(next).toHaveClass(/accent/);
    for (const name of ['Close', 'Download', 'Cancel download', 'Cancel install']) {
        await expect(dialog.getByRole('button', {name, exact: true})).toHaveCount(0);
    }
    if (SHOTS) {
        await page.mouse.move(0, 0);  // the pointer of the "Download" click is over "Continue"
        await page.screenshot({path: `${SHOTS}/downloads-done.png`, animations: 'disabled'});
    }
    await next.click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('heading', {name: /Welcome/})).toBeVisible();

    // One time in each app session.
    await page.reload();
    await sendState(page, false);
    await expect(page.getByRole('button', {name: 'Processing settings', exact: true})).toBeVisible({timeout: 60000});
    await expect(page.getByRole('dialog', {name: 'Download components'})).toHaveCount(0);
});

test('certify off with each file on the system: no dialog, and a missing provider alone does not open it', async ({page}) => {
    test.setTimeout(120000);
    await openApp(page, fake(COMPLETE));
    await sendState(page, false);
    await expect(page.getByRole('button', {name: 'Processing settings', exact: true})).toBeVisible({timeout: 60000});
    await page.waitForTimeout(1000);
    await expect(page.getByRole('dialog', {name: 'Download components'})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Certification'})).toHaveCount(0);
});

/** Opens the real-time processing settings and the execution provider list. */
async function openProviderList(page: Page) {
    await page.getByRole('button', {name: 'Processing settings', exact: true}).click({timeout: 60000});
    const settings = page.getByRole('dialog', {name: 'Real-time processing settings', exact: true});
    const list = settings.locator('button[aria-haspopup="listbox"][aria-label="Execution provider"]');
    await list.click();
    return {settings, list};
}

test('a provider that is not installed has the download icon; its choice applies only when the install is done', async ({page}) => {
    test.setTimeout(120000);
    const server = fake(COMPLETE);
    await openApp(page, server);
    await sendState(page, false);
    const {settings, list} = await openProviderList(page);
    // The provider list has the height, inset and text colour of the select beside it.
    const look = (locator: typeof list) => locator.evaluate(el => {
        const text = el.querySelector('p');
        const style = getComputedStyle(el);
        return {height: el.getBoundingClientRect().height, color: getComputedStyle(text ?? el).color,
            inset: Math.round(text ? text.getBoundingClientRect().left - el.getBoundingClientRect().left
                : parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth))};
    });
    const select = settings.getByRole('combobox', {name: 'Skeleton detection pipeline', exact: true});
    const [listLook, selectLook] = [await look(list), await look(select)];
    console.log(`provider list ${JSON.stringify(listLook)}, select ${JSON.stringify(selectLook)}`);
    expect(listLook.height).toBe(selectLook.height);
    expect(listLook.color).toBe(selectLook.color);
    expect(listLook.inset).toBe(selectLook.inset);
    // The list is a portal at the body: find its entries by role.
    await expect(page.getByRole('option', {name: /Pack EP/})).toBeVisible();
    await expect(page.getByRole('option', {name: /Plain EP/})).toBeVisible();
    await expect(page.getByRole('option', {name: /None EP/})).toHaveCount(0);
    await expect(page.getByRole('option', {name: /Pack EP/}).getByLabel('Not installed')).toBeVisible();
    if (SHOTS) await page.screenshot({path: `${SHOTS}/provider-list.png`});

    // Cancel: the old choice stays.
    await page.getByRole('option', {name: /Pack EP/}).click();
    let dialog = page.getByRole('dialog', {name: 'Download components'});
    await expect(dialog).toContainText('Pack EP');
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(dialog).toHaveCount(0);
    await expect(list).toContainText('Auto');

    // Download: the choice waits for the server to show the install done, also when both dialogs closed.
    await list.click();
    await page.getByRole('option', {name: /Pack EP/}).click();
    dialog = page.getByRole('dialog', {name: 'Download components'});
    await dialog.getByRole('button', {name: 'Download', exact: true}).click();
    await expect.poll(() => server.installs).toEqual([{execution_provider: 'pack-ep'}]);
    await sendState(page, false, {}, {pack_run: {action: 'install', execution_provider: 'pack-ep', phase: 'download'}});
    await expect(list).toContainText('Auto');
    await dialog.getByRole('button', {name: 'Close', exact: true}).click();
    await settings.getByRole('button', {name: 'Done', exact: true}).click();
    await expect(settings).toHaveCount(0);
    await sendState(page, false, {}, {last_pack_result: {action: 'install', execution_provider: 'pack-ep', result: 'done'}});
    await page.getByRole('button', {name: 'Processing settings', exact: true}).click();
    await expect(list).toContainText('Pack EP');
});

test('a refused install keeps the old choice and says why', async ({page}) => {
    test.setTimeout(120000);
    const server = {...fake(COMPLETE), installAnswer: 409};
    await openApp(page, server);
    await sendState(page, false);
    const {list} = await openProviderList(page);
    await page.getByRole('option', {name: /Pack EP/}).click();
    const dialog = page.getByRole('dialog', {name: 'Download components'});
    await dialog.getByRole('button', {name: 'Download', exact: true}).click();
    await expect(dialog).toContainText('Pack EP is refused here.');
    await dialog.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(list).toContainText('Auto');
});

test('an experimental provider with no download asks first with the experimental text', async ({page}) => {
    test.setTimeout(120000);
    const server = fake(COMPLETE);
    await openApp(page, server);
    await sendState(page, false);
    const {list} = await openProviderList(page);
    await page.getByRole('option', {name: /Plain EP/}).click();
    const dialog = page.getByRole('dialog', {name: 'Plain EP'});
    await expect(dialog).toContainText('This provider is experimental. It may not work reliably on this system. '
        + 'If you have problems, choose Auto or CPU.');
    const cancel = (await dialog.getByRole('button', {name: 'Cancel'}).boundingBox())!;
    const use = (await dialog.getByRole('button', {name: 'Use it'}).boundingBox())!;
    expect(cancel.x).toBeLessThan(use.x);
    if (SHOTS) await page.screenshot({path: `${SHOTS}/experimental-dialog.png`});
    await dialog.getByRole('button', {name: 'Use it'}).click();
    await expect.poll(() => server.optIns).toEqual([{execution_provider: 'plain-ep'}]);
    await expect(list).toContainText('Plain EP');
});

test('Auto that fell back to the CPU shows a notice from the server state', async ({page}) => {
    test.setTimeout(120000);
    await openApp(page, fake(COMPLETE));
    await sendState(page, false, {cpu_fallbacks: [{pipeline_id: 'rt-1', mode: 'realtime', execution_provider: 'pack-ep', label: 'Pack EP'}]});
    const notice = page.getByRole('status').filter({hasText: 'Pack EP could not start on this system.'});
    await expect(notice).toHaveText('Real-time processing uses the CPU: Pack EP could not start on this system.',
        {timeout: 60000});
    if (SHOTS) await page.screenshot({path: `${SHOTS}/cpu-notice.png`});
    await sendState(page, false);
    await expect(notice).toHaveCount(0);
});
