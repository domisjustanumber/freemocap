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
    // A test shows its window off-screen and does not hide it: a hidden window paints no frames, so each action of
    // Playwright waits for a stable element, and the test would not see what a person sees.
    const testRun = process.env.MEDIA_TEST === '1';
    const window = new BrowserWindow({width: 1200, height: 900, show: !testRun, ...(testRun ? {x: -20000, y: -20000, skipTaskbar: true} : {}),
        webPreferences: {preload: path.join(__dirname, 'take-preload.cjs'), contextIsolation: true, nodeIntegration: false,
            sandbox: true, backgroundThrottling: false}});
    if (testRun) window.showInactive();
    await window.loadURL(url);
}).catch((error: unknown) => { console.error(error); app.exit(1); });
app.on('window-all-closed', () => app.quit());
