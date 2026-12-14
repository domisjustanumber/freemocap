import {test, expect, _electron as electron} from '@playwright/test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {build} from 'esbuild';
import {createServer} from 'node:http';

// The download prompt of the first start (ADR-4RXT): the pack and the model files with their ticks, sizes, hosts and
// licences; "Download selected" sends only what stays ticked, and the progress of the started downloads shows.
test('download prompt sends the ticked items', async () => {
    const prompt = {due: true,
        pack: {execution_provider: 'gpu-ep', name: 'CUDA', download_bytes: 900_000_000, disk_bytes: 2_100_000_000, hosts: ['pypi.org'],
            licences: [{name: 'NVIDIA licence', url: 'https://example.invalid/nvidia'}]},
        models: {rtmpose_pipeline: 'default', total_bytes: 150_000_000, hosts: ['huggingface.co'], no_address: [], complete: false,
            files: [{name: 'rtmw:a16.onnx', filename: 'a16.onnx', model: 'rtmw', size: 'l', precision: 'fp16', bytes: 50_000_000, licence: 'Apache-2.0'},
                {name: 'rtmw:a32.onnx', filename: 'a32.onnx', model: 'rtmw', size: 'l', precision: 'fp32', bytes: 100_000_000, licence: 'Apache-2.0'}]}};
    const bundle = await build({bundle: true, write: false, format: 'esm', platform: 'browser', outdir: 'out',
        external: ['/images/*', '/fonts/*', '*.webp', '*.jpg'],
        alias: {'@': resolve('src')}, define: {'import.meta.env.DEV': 'false'},
        loader: {'.yaml': 'text', '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl'},
        stdin: {resolveDir: process.cwd(), loader: 'tsx', contents: `
            import './src/index.css';
            import {store} from './src/store/store';
            import React from 'react'; import {createRoot} from 'react-dom/client'; import {Provider} from 'react-redux';
            import {serverUrls} from './src/constants/server-urls';
            import {DownloadPromptSection} from './src/components/certification/DownloadPromptSection';
            serverUrls.setHost(location.hostname); serverUrls.setPort(Number(location.port));
            const certification = {host: {}, items: [], gpu_held_by: [], pending_reports: [], download_prompt: true};
            const send = (extra) => store.dispatch({type: 'connection/serverStateReceived', payload: {server_pid: 7,
                state: {camera_groups: {}, certification: {...certification, ...extra.certification}, model_download: extra.model_download}}});
            store.dispatch({type: 'connection/wsConnectionChanged', payload: true});
            send({});
            window.sendState = send;
            createRoot(document.getElementById('root')).render(<Provider store={store}><div className="modal-body">
                <DownloadPromptSection/></div></Provider>);
        `}});
    const script = bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text;
    const style = bundle.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? '';
    const answers: unknown[] = [];
    const server = createServer((request, response) => {
        if (request.url === '/entry.js') {
            response.setHeader('Content-Type', 'text/javascript'); response.end(script);
        } else if (request.url === '/entry.css') {
            response.setHeader('Content-Type', 'text/css'); response.end(style);
        } else if (request.url === '/freemocap/certify/download_prompt' && request.method === 'GET') {
            response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(prompt));
        } else if (request.url === '/freemocap/certify/download_prompt' && request.method === 'POST') {
            let text = '';
            request.on('data', chunk => { text += chunk; });
            request.on('end', () => {
                answers.push(JSON.parse(text));
                response.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify({answer: 'accepted',
                    pack: {code: 'started', message: null}, models: {code: 'started', message: null}}));
            });
        } else response.writeHead(200, {'Content-Type': 'text/html'}).end('<!doctype html><link rel="stylesheet" href="/entry.css"><div id="root"></div><script type="module" src="/entry.js"></script>');
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    const temporary = await mkdtemp(join(tmpdir(), 'download-prompt-'));
    const entry = join(temporary, 'electron-main.cjs');
    await build({stdin: {contents: `import {app, BrowserWindow} from 'electron';
        app.whenReady().then(() => { const window = new BrowserWindow({show: false, width: 900, height: 700}); window.loadURL('about:blank'); });`,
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
        await expect(page.getByText('Downloads for this system')).toBeVisible();
        await expect(page.getByText('CUDA: download 900 MB, 2.1 GB on disk')).toBeVisible();
        await expect(page.getByText('From pypi.org')).toBeVisible();
        await expect(page.getByRole('link', {name: 'NVIDIA licence'})).toBeVisible();
        await expect(page.getByText('a16.onnx')).toBeVisible();
        await page.screenshot({path: '../.test-artifacts/download-prompt.png', fullPage: true});
        await page.getByText('a32.onnx').click();
        await page.getByRole('button', {name: 'Download selected'}).click();
        await expect.poll(() => answers).toEqual([{execution_provider: 'gpu-ep', model_files: ['rtmw:a16.onnx']}]);
        await page.evaluate(() => (window as unknown as {sendState: (state: object) => void}).sendState({certification: {
            download_prompt: false, pack_run: {action: 'install', execution_provider: 'gpu-ep', phase: 'download',
                bytes_done: 90_000_000, bytes_total: 900_000_000}},
            model_download: {rtmpose_pipeline: 'default', state: 'running', bytes_done: 10_000_000, total_bytes: 50_000_000,
                current_file: 'a16.onnx', downloaded: []}}));
        await expect(page.getByText('Installing CUDA: 90 MB of 900 MB downloaded')).toBeVisible();
        await expect(page.getByText('Downloading a16.onnx')).toBeVisible();
        await expect(page.getByRole('button', {name: 'Download selected'})).toHaveCount(0);
    } finally {
        await application.close();
        server.close();
        await rm(temporary, {recursive: true, force: true});
    }
});
