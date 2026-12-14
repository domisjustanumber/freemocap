import {test, expect, _electron as electron} from '@playwright/test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {build} from 'esbuild';
import {createServer} from 'node:http';

// The EP pack panel (ADR-47T3): a wheel pack to install shows its download and licence, a stale pack shows Update,
// a pack in the EP store shows Remove with the pack text, a bundled pack shows nothing, and a Windows ML EP keeps its rows.
test('EP pack panel with wheel packs and a Windows ML EP', async () => {
    const providers = [
        {key: 'trt-rtx', label: 'TensorRT RTX', source: 'pypi', state: 'not_installed', installed: false, place: null,
            download_bytes: 640_000_000, licences: [{name: 'NVIDIA licence', url: 'https://example.invalid/nvidia'}]},
        {key: 'cuda', label: 'CUDA', source: 'pypi', state: 'stale', installed: true, place: 'store', download_bytes: 480_000_000,
            licences: [{name: 'NVIDIA licence', url: 'https://example.invalid/nvidia'}]},
        {key: 'migraphx', label: 'MIGraphX', source: 'amd', state: 'ready', installed: true, place: 'store', download_bytes: 0,
            licences: []},
        {key: 'bundled', label: 'Bundled', source: 'pypi', state: 'ready', installed: true, place: 'bundled', download_bytes: 0,
            licences: []},
        {key: 'amdgpu', label: 'AMD GPU', source: 'windows-ml', state: 'not_installed', installed: false, place: null},
    ].map(row => ({description: '', usable: false, install_hint: null, uses_gpu: true, devices: [], checks: [], ...row}));
    const bundle = await build({bundle: true, write: false, format: 'esm', platform: 'browser', outdir: 'out',
        external: ['/images/*', '/fonts/*', '*.webp', '*.jpg'],
        alias: {'@': resolve('src')}, define: {'import.meta.env.DEV': 'false'},
        loader: {'.yaml': 'text', '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl'},
        stdin: {resolveDir: process.cwd(), loader: 'tsx', contents: `
            import './src/index.css';
            import {store} from './src/store/store';
            import React from 'react'; import {createRoot} from 'react-dom/client'; import {Provider} from 'react-redux';
            import {EpPackPanel} from './src/components/mocap-setup/ep-pack-panel';
            const providers = ${JSON.stringify(providers)};
            createRoot(document.getElementById('root')).render(<Provider store={store}><div className="settings-panel">
                <EpPackPanel providers={{providers, certification: {pack_run: {action: 'install', execution_provider: 'trt-rtx',
                    phase: 'download', bytes_done: 120000000, bytes_total: 640000000}}} as never}/>
            </div></Provider>);
        `}});
    const script = bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text;
    const style = bundle.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? '';
    const server = createServer((request, response) => {
        if (request.url === '/entry.js') {
            response.setHeader('Content-Type', 'text/javascript'); response.end(script);
        } else if (request.url === '/entry.css') {
            response.setHeader('Content-Type', 'text/css'); response.end(style);
        } else response.writeHead(200, {'Content-Type': 'text/html'}).end('<!doctype html><link rel="stylesheet" href="/entry.css"><div id="root"></div><script type="module" src="/entry.js"></script>');
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const temporary = await mkdtemp(join(tmpdir(), 'ep-pack-'));
    const entry = join(temporary, 'electron-main.cjs');
    await build({stdin: {contents: `import {app, BrowserWindow} from 'electron';
        app.whenReady().then(() => { const window = new BrowserWindow({show: false, width: 900, height: 600}); window.loadURL('about:blank'); });`,
        loader: 'ts'}, bundle: true, platform: 'node', external: ['electron'], outfile: entry});
    const application = await electron.launch({executablePath: process.env.FREEMOCAP_TEST_ELECTRON,
        args: [...(process.env.FREEMOCAP_TEST_DISABLE_GPU === '1' ? ['--disable-gpu'] : []), entry]});
    const page = await application.firstWindow();
    await page.addInitScript(() => {
        (window as unknown as {electronAPI: unknown}).electronAPI = {
            baseDataFolder: '/tmp/freemocap_data', installKind: 'other', invoke: async () => ({json: true}),
            onMenuAction: () => () => {}, sendMenuLabels: () => {}, onUpdateAvailable: () => () => {},
            onDownloadProgress: () => () => {}, onUpdateDownloaded: () => () => {}, onUpdateError: () => () => {},
        };
    });
    try {
        const address = server.address(); if (!address || typeof address === 'string') throw new Error('No address');
        await page.goto(`http://127.0.0.1:${address.port}`);
        const row = (label: string) => page.getByRole('status').filter({hasText: label}).first();
        await expect(row('TensorRT RTX (download 640 MB): not installed')).toBeVisible();
        await expect(row('TensorRT RTX').getByRole('link', {name: 'NVIDIA licence'})).toBeVisible();
        await expect(row('TensorRT RTX (download').getByRole('button', {name: 'Remove'})).toHaveCount(0);
        await expect(row('CUDA (download 480 MB): an older version is installed').getByRole('button', {name: 'Update'})).toBeVisible();
        await expect(row('MIGraphX: installed').getByRole('button', {name: 'Install'})).toHaveCount(0);
        await expect(page.getByText('Bundled')).toHaveCount(0);
        await expect(row('AMD GPU (Windows ML): not installed')).toBeVisible();
        await expect(page.getByText('Installing TensorRT RTX: 120 MB of 640 MB downloaded')).toBeVisible();
        await row('MIGraphX: installed').getByRole('button', {name: 'Remove'}).click();
        await expect(page.getByText('Remove MIGraphX? FreeMoCap deletes its downloaded files. You can install it again later.'))
            .toBeVisible();
        await page.screenshot({path: '../.test-artifacts/ep-pack-panel.png', fullPage: true});
    } finally {
        await application.close();
        server.close();
        await rm(temporary, {recursive: true, force: true});
    }
});
