// electron/main/index.ts
import {app, BrowserWindow} from 'electron';
import {setupIPC} from './ipc';
import {WindowManager} from './services/window-manager';
import {PythonServer} from './services/python-server';
import {UpdateHandler} from './services/update-handler';
import {LifecycleLogger} from './services/logger';
import {buildApplicationMenu} from './services/menu-builder';
import {installTakeHandler, registerTakeScheme} from '../../src/player/main/take-scheme.ts';
import {setTakeHandler} from './api';
import {getBaseDataFolder} from './base-folder';
import path from 'node:path';

// Export environment configuration
export const APP_ENVIRONMENT = {
    IS_DEV: process.env.NODE_ENV === 'development',
    VITE_DEV_SERVER_URL: process.env.VITE_DEV_SERVER_URL,
};


// Platform config
// if (os.release().startsWith('6.1')) app.disableHardwareAcceleration();
if (process.platform === 'win32') app.setAppUserModelId(app.getName());

// The scheme of the take handler of the shared player must be registered before `app` is ready
registerTakeScheme();

// Prevent multiple instances
const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
    app.quit();
} else {
    app.on('second-instance', () => {
        // Someone tried to run a second instance, focus our window instead
        const windows = BrowserWindow.getAllWindows();
        if (windows.length > 0) {
            const window = windows[0];
            if (window.isMinimized()) window.restore();
            window.focus();
        }
    });

    // App lifecycle
    app.whenReady().then(async () => {
        LifecycleLogger.logProcessInfo();
        console.log('App is ready');

        // The take handler of the shared player: the recordings folder of the base data folder (read at each open,
        // so a change of the base folder applies) and the folders picked in this run
        setTakeHandler(await installTakeHandler({
            get recordingsFolder() { return path.join(getBaseDataFolder(), 'recordings'); },
        }));

        // Setup IPC
        setupIPC();

        // Build the native application menu with shortcuts
        buildApplicationMenu();

        // Create window
        const mainWindow = WindowManager.createMainWindow();

        // Initialize auto-updater (only in production)
        if (!APP_ENVIRONMENT.IS_DEV) {
            UpdateHandler.initialize(mainWindow);
        }

    });

    app.on('window-all-closed', () => {
        console.log('All windows closed, quitting...');
        app.quit(); // before-quit shuts the server down
    });

    app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0) {
            WindowManager.createMainWindow();
        }
    });

    app.on('before-quit', async (event) => {
        event.preventDefault();
        console.log('App is quitting, cleaning up...');
        UpdateHandler.shutdown();
        await PythonServer.shutdown();
        app.exit(0);
    });
}
