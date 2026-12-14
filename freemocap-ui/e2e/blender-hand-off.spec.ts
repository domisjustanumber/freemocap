import {test, expect, _electron as electron} from '@playwright/test';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {resolve} from 'node:path';

// The snap and the Flatpak hand the Blender export to the user (ADR-VM15). With the install kind
// of a snap, the dialog lists the steps with the values of the recording, the version picker asks
// for a new add-on file, and the folder button calls the desktop.
test('Blender hand-off dialog and snap camera notice', async () => {
    const bundle = await build({bundle: true, write: false, format: 'esm', platform: 'browser', outdir: 'out', external: ['/images/*', '/fonts/*', '*.webp', '*.jpg'],
        alias: {'@': resolve('src')}, define: {'import.meta.env.DEV': 'false'},
        loader: {'.yaml': 'text', '.svg': 'dataurl', '.png': 'dataurl', '.woff2': 'dataurl', '.woff': 'dataurl', '.ttf': 'dataurl'},
        stdin: {resolveDir: process.cwd(), loader: 'tsx', contents: `
            import './src/index.css';
            import './src/store/store';
            import React from 'react'; import {createRoot} from 'react-dom/client';
            import {BlenderHandOffModal} from './src/components/blender-hand-off/BlenderHandOffModal';
            import {SnapCameraNotice} from './src/components/control-panels/camera-config-panel/camera-config-tree-view/SnapCameraNotice';
            import {serverUrls} from './src/constants/server-urls';
            serverUrls.setHost(location.hostname); serverUrls.setPort(Number(location.port));
            createRoot(document.getElementById('root')).render(<>
                <SnapCameraNotice/>
                <BlenderHandOffModal open onClose={() => {}} recordingFolderPath="/home/user/freemocap_data/recordings/session_1"/>
            </>);
        `}});
    const script = bundle.outputFiles.find(file => file.path.endsWith('.js'))!.text;
    const style = bundle.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? '';
    const bodies: unknown[] = [];
    const server = createServer((request, response) => {
        if (request.url?.endsWith('/blender/hand-off/targets')) {
            response.writeHead(200, {'Content-Type': 'application/json'});
            response.end(JSON.stringify({versions: ['5.2', '4.5', '4.2'], default_version: '5.2'}));
        } else if (request.url?.endsWith('/blender/hand-off')) {
            let text = '';
            request.on('data', chunk => { text += chunk; });
            request.on('end', () => {
                const body = JSON.parse(text);
                bodies.push(body);
                response.writeHead(200, {'Content-Type': 'application/json'});
                response.end(JSON.stringify({addon_path: `${body.recordingFolderPath}/freemocap_blender_addon-blender${body.blenderVersion}.zip`,
                    blender_version: body.blenderVersion, recording_path: body.recordingFolderPath,
                    import_route: 'parquet_segments', import_route_label: 'Parquet: saved segments', run_id: 2}));
            });
        } else if (request.url === '/entry.js') {
            response.setHeader('Content-Type', 'text/javascript'); response.end(script);
        } else if (request.url === '/entry.css') {
            response.setHeader('Content-Type', 'text/css'); response.end(style);
        } else response.writeHead(200, {'Content-Type': 'text/html'}).end('<!doctype html><link rel="stylesheet" href="/entry.css"><div id="root"></div><script type="module" src="/entry.js"></script>');
    });
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    // Electron is the browser of the app, so the test needs no other browser.
    const temporary = await mkdtemp(join(tmpdir(), 'hand-off-'));
    const entry = join(temporary, 'electron-main.cjs');
    await build({stdin: {contents: `import {app, BrowserWindow} from 'electron';
        app.whenReady().then(() => { const window = new BrowserWindow({show: false, width: 1100, height: 900}); window.loadURL('about:blank'); });`,
        loader: 'ts'}, bundle: true, platform: 'node', external: ['electron'], outfile: entry});
    const application = await electron.launch({executablePath: process.env.FREEMOCAP_TEST_ELECTRON,
        args: [...(process.env.FREEMOCAP_TEST_DISABLE_GPU === '1' ? ['--disable-gpu'] : []), entry]});
    const page = await application.firstWindow();
    await page.addInitScript(() => {
        const calls: Array<[string, unknown]> = [];
        (window as unknown as {ipcCalls: typeof calls}).ipcCalls = calls;
        (window as unknown as {electronAPI: unknown}).electronAPI = {
            baseDataFolder: '/home/user/freemocap_data', installKind: 'snap',
            invoke: async (path: string, input: unknown) => {
                calls.push([path, input]);
                return {json: path === 'app.snapCameraConnected' ? false : true};
            },
            onMenuAction: () => () => {}, sendMenuLabels: () => {},
            onUpdateAvailable: () => () => {}, onDownloadProgress: () => () => {},
            onUpdateDownloaded: () => () => {}, onUpdateError: () => () => {},
        };
    });
    try {
        const address = server.address(); if (!address || typeof address === 'string') throw new Error('No address');
        await page.goto(`http://127.0.0.1:${address.port}`);
        await expect(page.getByText('FreeMoCap cannot see your cameras')).toBeVisible();
        await expect(page.getByText('sudo snap connect freemocap:camera')).toBeVisible();
        const dialog = page.getByRole('dialog', {name: 'Export to Blender'});
        await expect(dialog.getByText('/home/user/freemocap_data/recordings/session_1', {exact: true})).toBeVisible();
        await expect(dialog.getByText('Parquet: saved segments', {exact: true})).toBeVisible();
        await expect(dialog.getByText('Set "Run" to:')).toBeVisible();
        await expect(dialog.getByText(/freemocap_blender_addon-blender5\.2\.zip/)).toBeVisible();
        await page.screenshot({path: '../.test-artifacts/blender-hand-off.png', fullPage: true});
        await dialog.getByRole('button', {name: 'Blender 4.5'}).click();
        await expect(dialog.getByText(/freemocap_blender_addon-blender4\.5\.zip/)).toBeVisible();
        expect(bodies.map(body => (body as {blenderVersion: string}).blenderVersion)).toEqual(['5.2', '4.5']);
        await dialog.getByRole('button', {name: 'Open recording folder'}).click();
        await expect.poll(() => page.evaluate(() => (window as unknown as {ipcCalls: Array<[string, unknown]>}).ipcCalls
            .filter(([path]) => path === 'fileSystem.openFolder'))).toEqual([['fileSystem.openFolder', {path: '/home/user/freemocap_data/recordings/session_1'}]]);
    } finally {
        await application.close();
        await new Promise<void>(done => server.close(() => done()));
        await rm(temporary, {recursive: true, force: true});
    }
});
