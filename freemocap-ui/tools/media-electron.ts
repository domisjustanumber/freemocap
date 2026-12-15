import {app, BrowserWindow} from 'electron';

// Playwright adds inspector switches before the application arguments.
const url = process.argv.find(argument => argument.startsWith('http://127.0.0.1:'));
if (!url || !url.startsWith('http://127.0.0.1:')) throw new Error('A local prototype URL is required');
void app.whenReady().then(async () => {
    // A test shows its window off-screen and does not hide it: a hidden window paints no frames, so each action of
    // Playwright waits for a stable element, and the test would not see what a person sees.
    const testRun = process.env.MEDIA_TEST === '1';
    const window = new BrowserWindow({width: 1200, height: 900, show: !testRun, ...(testRun ? {x: -20000, y: -20000, skipTaskbar: true} : {}),
        webPreferences: {contextIsolation: true, nodeIntegration: false, backgroundThrottling: false}});
    if (testRun) window.showInactive();
    await window.loadURL(url);
}).catch((error: unknown) => { console.error(error); app.exit(1); });
app.on('window-all-closed', () => app.quit());
