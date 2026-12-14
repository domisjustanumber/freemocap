import {app, BrowserWindow, ipcMain} from 'electron';
import electronUpdater from 'electron-updater';
import {isSandboxed} from './install-kind';

// electron-updater is CommonJS. Its `autoUpdater` is a lazy getter that Node's
// ESM named-export detection does not see, so a namespace import gives
// undefined in the packed app. Read it from the default export (as api.ts does).
const {autoUpdater} = electronUpdater;

export class UpdateHandler {
    private mainWindow: BrowserWindow;

    constructor(window: BrowserWindow) {
        this.mainWindow = window;
        this.setupAutoUpdater();
        this.registerIpcHandlers();
    }

    private setupAutoUpdater() {
        autoUpdater.autoDownload = false;
        autoUpdater.disableWebInstaller = false;
        autoUpdater.allowDowngrade = false;

        autoUpdater.on('checking-for-update', () => {
            console.log('Checking for updates...');
        });

        autoUpdater.on('update-available', (info) => {
            console.log('Update available:', info);
            this.mainWindow.webContents.send('update-available', {
                version: info.version,
                currentVersion: app.getVersion(),
            });
        });

        autoUpdater.on('update-not-available', () => {
            console.log('No updates available');
        });

        autoUpdater.on('download-progress', (progress) => {
            this.mainWindow.webContents.send('download-progress', progress);
        });

        autoUpdater.on('update-downloaded', () => {
            this.mainWindow.webContents.send('update-downloaded');
        });

        autoUpdater.on('error', (error) => {
            console.error('Update error:', error);
            this.mainWindow.webContents.send('update-error', error);
        });
    }

    private registerIpcHandlers() {
        ipcMain.handle('check-update', async () => {
            if (!app.isPackaged) {
                return {
                    error: 'Updates only work in packaged app',
                    available: false
                };
            }
            return await autoUpdater.checkForUpdatesAndNotify();
        });

        ipcMain.handle('download-update', async () => {
            if (isSandboxed()) throw new Error('This install gets its updates from your software app.');
            return await autoUpdater.downloadUpdate();
        });

        ipcMain.handle('install-update', () => {
            if (isSandboxed()) throw new Error('This install gets its updates from your software app.');
            autoUpdater.quitAndInstall(false, true);
        });
    }

    static shutdown() {
        // Clean up any update-related resources if needed
        console.log('UpdateHandler shutdown');
    }

    static initialize(window: BrowserWindow) {
        return new UpdateHandler(window);
    }
}
