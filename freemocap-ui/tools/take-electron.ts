// The Electron main process of e2e/take-playback.spec.ts: the take handler of the shared player with a scratch
// recordings folder, the preload bridge, and the harness page of prototypes/take-playback.
import {app, BrowserWindow} from 'electron';
import path from 'node:path';
import {installTakeHandler, registerTakeScheme} from '../src/player/main/take-scheme.ts';

const url = process.argv.find(argument => argument.startsWith('http://127.0.0.1:'));
const scratch = process.env.TAKE_TEST_SCRATCH;
if (!url || !scratch) throw new Error('A local harness URL and TAKE_TEST_SCRATCH are required');
registerTakeScheme();
// the list of recently opened folders goes into the scratch folder
app.setPath('userData', path.join(scratch, 'user-data'));
void app.whenReady().then(async () => {
    await installTakeHandler({recordingsFolder: path.join(scratch, 'recordings')});
    const window = new BrowserWindow({width: 1200, height: 900, show: process.env.MEDIA_TEST !== '1',
        webPreferences: {preload: path.join(__dirname, 'take-preload.cjs'), contextIsolation: true, nodeIntegration: false,
            sandbox: true, backgroundThrottling: false}});
    await window.loadURL(url);
}).catch((error: unknown) => { console.error(error); app.exit(1); });
app.on('window-all-closed', () => app.quit());
