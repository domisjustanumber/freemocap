import fs from 'node:fs';
import path from 'node:path';
import {execFile} from 'node:child_process';

/**
 * The kind of install that runs this app (ADR-22S3).
 *
 * - `snap` and `flatpak` are sandboxes. Their store updates the app, so the app shows an update
 *   notice only. They cannot start the Blender of the user.
 * - `appimage` and `deb` update through electron-updater.
 * - `other` is Windows, macOS, a source run or an unpacked build.
 */
export type InstallKind = 'snap' | 'flatpak' | 'appimage' | 'deb' | 'other';

export interface InstallKindInputs {
    env: Record<string, string | undefined>;
    resourcesPath: string | undefined;
    exists: (file: string) => boolean;
    read: (file: string) => string;
}

export function detectInstallKind(inputs: InstallKindInputs): InstallKind {
    const {env, resourcesPath, exists, read} = inputs;
    if (env.SNAP && env.SNAP_NAME) return 'snap';
    if (env.FLATPAK_ID || exists('/.flatpak-info')) return 'flatpak';
    if (env.APPIMAGE) return 'appimage';
    if (resourcesPath) {
        const packageType = path.join(resourcesPath, 'package-type');
        if (exists(packageType)) {
            try {
                if (read(packageType).trim() === 'deb') return 'deb';
            } catch {
                // An unreadable file gives no kind.
            }
        }
    }
    return 'other';
}

let cached: InstallKind | null = null;

export function installKind(): InstallKind {
    if (cached === null) {
        cached = detectInstallKind({
            env: process.env,
            resourcesPath: process.resourcesPath,
            exists: (file) => fs.existsSync(file),
            read: (file) => fs.readFileSync(file, 'utf-8'),
        });
    }
    return cached;
}

export function isSandboxed(kind: InstallKind = installKind()): boolean {
    return kind === 'snap' || kind === 'flatpak';
}

/**
 * Whether the `camera` plug of the snap is connected. `snapctl is-connected` exits with 0 when it is
 * connected and with 1 when it is not. Outside a snap, or when snapctl fails otherwise, the answer is
 * `null`: no notice.
 */
export function snapCameraConnected(kind: InstallKind = installKind()): Promise<boolean | null> {
    if (kind !== 'snap') return Promise.resolve(null);
    return new Promise((resolve) => {
        execFile('snapctl', ['is-connected', 'camera'], {timeout: 5000}, (error) => {
            if (!error) return resolve(true);
            const code: unknown = (error as {code?: unknown}).code;
            resolve(code === 1 ? false : null);
        });
    });
}
